import type { LoanEvent } from '@bt/shared/types';
import { getCurrencyDecimals, roundMoneyValues } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';
import { connection } from '@models/connection';
import LoanDetails from '@models/loan-details.model';
import { updateTransactions } from '@models/transactions-query';
import { loanViewInclude } from '@root/serializers/loans.serializer';
import { updateAccount } from '@services/accounts.service';
import { assertOwnAssetOrVehicle } from '@services/accounts/assert-own-asset-or-vehicle';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { assertCategoryOwnedByUser, getOwnedUserDefaultCategoryId } from '@services/categories/owned-category';
import { withTransaction } from '@services/common/with-transaction';
import { utcDayKey } from '@services/loans/anchor-day';
import { sameCurrencyLoanCashLegsSql } from '@services/loans/count-loan-payments.service';
import { projectLoanOverpay, sumPostAnchorPaymentLegs } from '@services/loans/project-loan-overpay';
import { recomputeLoanBalance } from '@services/loans/recompute-loan-balance.service';
import { assertTagsOwnedByUser } from '@services/tags/assert-tags-owned-by-user';
import { Op, literal } from 'sequelize';

import type { UpdateLoanBody } from './zod-schemas';

interface UpdateLoanParams extends UpdateLoanBody {
  userId: number;
  accountId: string;
  /**
   * Internal-only, not part of the PATCH API: POST /loans/:id/events translates
   * its body.text into this field so both endpoints share one service.
   */
  appendNote?: string;
}

/** Both legs of every payment to the loan that sit on the owner's accounts, planned and trashed ones included. */
const loanPaymentLegIdsSql = ({ loanAccountId, ownerUserId }: { loanAccountId: string; ownerUserId: number }) => `(
  -- planned-ok: planned and trashed payments follow too, so a later confirm or restore keeps the category
  SELECT t.id FROM "Transactions" l
  JOIN "Transactions" t ON t."transferId" = l."transferId" AND t."transferNature" = 'transfer_to_loan'
  JOIN "Accounts" a ON a.id = t."accountId" AND a."userId" = ${Number(ownerUserId)}
  WHERE l."accountId" = ${connection.sequelize.escape(loanAccountId)} AND l."transferNature" = 'transfer_to_loan'
)`;

const updateLoanImpl = async (params: UpdateLoanParams) => {
  const {
    userId,
    accountId,
    name,
    currentBalance: requestedCurrentBalance,
    currentBalanceAsOf,
    appendNote,
    applyToExistingPayments,
    paymentTagIds,
    defaultCategoryId,
    recategorizePastPayments,
    ...detailFields
  } = params;

  const loan = await findOrThrowNotFound({
    query: LoanDetails.findOne({
      where: { accountId, userId },
      include: [{ model: Accounts, as: 'account' }],
    }),
    message: t({ key: 'loans.loanNotFound' }),
  });
  if (defaultCategoryId) await assertCategoryOwnedByUser({ userId, categoryId: defaultCategoryId });

  // Every amount of the loan is held at the decimals of the loan account's currency.
  const { plannedPayment, minPayment, currentBalance, fixedPrincipal } = await roundMoneyValues({
    values: {
      plannedPayment: detailFields.plannedPayment,
      fixedPrincipal: detailFields.fixedPrincipal,
      minPayment: detailFields.minPayment,
      currentBalance: requestedCurrentBalance,
    },
    userId,
    currencyCode: loan.account.currencyCode,
    mode: 'half-up',
  });

  const now = new Date();
  const newEvents: LoanEvent[] = [];
  const detailUpdates: Record<string, unknown> = {};

  if (detailFields.interestRate !== undefined && loan.interestRate !== detailFields.interestRate) {
    newEvents.push({
      type: 'rate_change',
      at: now.toISOString(),
      from: loan.interestRate,
      to: detailFields.interestRate,
    });
    detailUpdates.interestRate = detailFields.interestRate;
  }

  if (detailFields.termMonths !== undefined && detailFields.termMonths !== loan.termMonths) {
    // `null` is a meaningful value here ("no term set") — recorded as-is so
    // the timeline can distinguish "term cleared" from "term set to N months".
    newEvents.push({
      type: 'term_change',
      at: now.toISOString(),
      from: loan.termMonths,
      to: detailFields.termMonths ?? null,
    });
    detailUpdates.termMonths = detailFields.termMonths;
  }

  if (plannedPayment !== undefined) {
    const current = loan.plannedPayment;
    const next = plannedPayment;
    const changed = current === null || next === null ? current !== next : !current.equals(next);
    if (changed) {
      // `null` means "no planned payment set" — recorded as-is so the
      // timeline can distinguish "cleared" from "set to zero".
      newEvents.push({
        type: 'planned_payment_change',
        at: now.toISOString(),
        fromCents: current === null ? null : current.toNumber(),
        toCents: next === null ? null : next.toNumber(),
      });
      detailUpdates.plannedPayment = plannedPayment;
      detailUpdates.refPlannedPayment =
        plannedPayment === null
          ? null
          : await calculateRefAmount({
              userId,
              definitionOwnerUserId: userId,
              amount: plannedPayment,
              baseCode: loan.account.currencyCode,
              date: now,
            });
    }
  }

  if (minPayment !== undefined) {
    detailUpdates.minPayment = minPayment;
    detailUpdates.refMinPayment =
      minPayment === null
        ? null
        : await calculateRefAmount({
            userId,
            definitionOwnerUserId: userId,
            amount: minPayment,
            baseCode: loan.account.currencyCode,
            date: now,
          });
  }

  if (fixedPrincipal !== undefined) detailUpdates.fixedPrincipal = fixedPrincipal?.isZero() ? null : fixedPrincipal;
  const startDateChanged = detailFields.startDate !== undefined && detailFields.startDate !== loan.startDate;
  if (startDateChanged) detailUpdates.startDate = detailFields.startDate;
  if (detailFields.paymentDayOfMonth !== undefined) detailUpdates.paymentDayOfMonth = detailFields.paymentDayOfMonth;
  if (detailFields.lenderName !== undefined) detailUpdates.lenderName = detailFields.lenderName;
  if (detailFields.accountNumber !== undefined) detailUpdates.accountNumber = detailFields.accountNumber;
  if (detailFields.securedByAccountId !== undefined) {
    await assertOwnAssetOrVehicle({
      userId,
      accountId: detailFields.securedByAccountId,
      errorKey: 'loans.securedByInvalidAccount',
    });
    detailUpdates.securedByAccountId = detailFields.securedByAccountId;
  }

  if (detailFields.countPrincipalAsSpending !== undefined) {
    detailUpdates.countPrincipalAsSpending = detailFields.countPrincipalAsSpending;
  }

  const previousDefaultCategoryId = loan.defaultCategoryId;
  const defaultCategoryChanged = defaultCategoryId !== undefined && defaultCategoryId !== previousDefaultCategoryId;
  if (defaultCategoryChanged) detailUpdates.defaultCategoryId = defaultCategoryId;

  if (appendNote !== undefined) {
    newEvents.push({ type: 'note', at: now.toISOString(), text: appendNote });
  }

  // API takes a positive outstanding amount; loan accounts persist it negated
  // (liability convention). An echo of the current balance WITHOUT an as-of date
  // is dropped (no bogus event, anchor stays); with `currentBalanceAsOf` it is a
  // genuine re-anchor — the same amount asserted on a different date changes
  // which payment legs count as post-anchor.
  const balanceDiffers = currentBalance !== undefined && !currentBalance.negate().equals(loan.account.currentBalance);
  let anchorInitialBalance: Money | null = null;
  let anchorRefInitialBalance: Money | null = null;

  if (currentBalance !== undefined && (balanceDiffers || currentBalanceAsOf !== undefined)) {
    // A correction moves the balance anchor: the new amount becomes
    // Accounts.initialBalance on the asserted date and `recomputeLoanBalance`
    // folds in post-anchor payment legs. The boundary is inclusive (legs dated
    // >= anchor date count), so the corrected amount is the outstanding *before*
    // that day's payments — keeps "create loan today, log today's payment"
    // working. Accepted trade-off: correcting to a post-payment statement
    // balance on the day that payment is logged applies it twice.
    const asOfDate = currentBalanceAsOf ?? utcDayKey({ date: now });

    // The outstanding balance can't be known before the loan originated. The
    // start date may be set in this same PATCH (`detailFields.startDate`) or,
    // if untouched, taken from the persisted row. Rejected before any DB write.
    const effectiveStartDate = detailFields.startDate ?? loan.startDate;
    if (asOfDate < effectiveStartDate) {
      throw new ValidationError({ message: t({ key: 'loans.correctionAsOfBeforeStartDate' }) });
    }

    anchorInitialBalance = currentBalance.negate();

    // Re-anchoring changes which payment legs count as post-anchor, so the
    // asserted balance must leave room for every leg dated on/after the new
    // as-of date — otherwise `recomputeLoanBalance` would push the outstanding
    // past zero into credit and stamp a bogus `paid_off` event. Projected
    // exactly zero is allowed (a legit backdated payoff). Rejected before any
    // DB write.
    const postAnchorPaymentsTotal = await sumPostAnchorPaymentLegs({
      loanAccountId: accountId,
      userId,
      anchorDate: asOfDate,
    });
    const { projectedBalance, overpaysBy } = projectLoanOverpay({
      projectedBalance: anchorInitialBalance.add(postAnchorPaymentsTotal),
    });
    if (overpaysBy.isPositive()) {
      const { currencyCode } = loan.account;
      const decimals = await getCurrencyDecimals({ userId, code: currencyCode });
      const formatAmount = (amount: Money) => `${amount.toDecimalString(decimals)} ${currencyCode}`;
      throw new ValidationError({
        message: t({
          key: 'loans.correctionOverpay',
          variables: {
            overpayAmount: formatAmount(projectedBalance),
            paymentsTotal: formatAmount(postAnchorPaymentsTotal),
            asOfDate,
          },
        }),
      });
    }

    anchorRefInitialBalance = await calculateRefAmount({
      userId,
      definitionOwnerUserId: userId,
      amount: anchorInitialBalance,
      baseCode: loan.account.currencyCode,
      date: now,
    });
    detailUpdates.balanceAnchorDate = asOfDate;
    // Manual balance edits leave no transaction trail — this timeline event is
    // the only record of the correction.
    newEvents.push({
      type: 'balance_correction',
      at: now.toISOString(),
      fromCents: loan.account.currentBalance.abs().toNumber(),
      toCents: currentBalance.toNumber(),
    });
  }

  if (newEvents.length > 0) {
    detailUpdates.events = [...(loan.events ?? []), ...newEvents];
  }

  // Persist the sidecar (including the moved anchor date) first: the recompute
  // below reads `balanceAnchorDate` to decide which payment legs are post-anchor.
  if (Object.keys(detailUpdates).length > 0) {
    await loan.update(detailUpdates);
  }

  if (paymentTagIds !== undefined) {
    await loan.$set('paymentTags', await assertTagsOwnedByUser({ userId, tagIds: paymentTagIds }));
  }

  // Planned and trashed payments follow too, so a later confirm or restore keeps the setting.
  if (applyToExistingPayments) {
    await updateTransactions({
      values: { countPrincipalAsSpending: loan.countPrincipalAsSpending },
      where: {
        id: { [Op.in]: literal(`(SELECT c.id ${sameCurrencyLoanCashLegsSql({ loanAccountIds: [accountId] })})`) },
      },
      // A reporting flag: no balance moves, so the balance hooks have nothing to do.
      hooks: false,
      paranoid: false,
      planned: 'include',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
    });
  }

  if (recategorizePastPayments && defaultCategoryChanged) {
    const userDefaultCategoryId = await getOwnedUserDefaultCategoryId({ userId });
    const fromCategoryId = previousDefaultCategoryId ?? userDefaultCategoryId;
    const toCategoryId = defaultCategoryId ?? userDefaultCategoryId;
    if (fromCategoryId && toCategoryId && fromCategoryId !== toCategoryId) {
      await updateTransactions({
        values: { categoryId: toCategoryId },
        where: {
          categoryId: fromCategoryId,
          id: { [Op.in]: literal(loanPaymentLegIdsSql({ loanAccountId: accountId, ownerUserId: userId })) },
        },
        hooks: false,
        paranoid: false,
        planned: 'include',
        access: 'unscoped-internal',
        balanceAdjustments: 'include',
      });
    }
  }

  // Name routes through the canonical account-update path; the balance write is
  // separate because a correction sets the anchor directly (see below).
  if (name !== undefined) {
    await updateAccount({ id: accountId, userId, name });
  }

  if (anchorInitialBalance !== null && anchorRefInitialBalance !== null) {
    // Set the anchor balance directly — `updateAccount` shifts initialBalance by
    // the balance diff, which would defeat re-anchoring.
    await Accounts.update(
      { initialBalance: anchorInitialBalance, refInitialBalance: anchorRefInitialBalance },
      { where: { id: accountId, userId } },
    );
  }

  // Recompute last — it reads the persisted balanceAnchorDate and startDate
  // (LoanDetails) and initialBalance (Accounts).
  if (anchorInitialBalance !== null || startDateChanged) {
    await recomputeLoanBalance({ loanAccountId: accountId, userId });
  }

  return loan.reload({ include: loanViewInclude() });
};

export const updateLoan = withTransaction(updateLoanImpl);
