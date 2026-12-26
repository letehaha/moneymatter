import { ACCOUNT_CATEGORIES, ACCOUNT_TYPES } from '@bt/shared/types';
import { roundMoneyValues } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { createAccount as createAccountInDb, getAccountById, updateAccountById } from '@models/accounts.model';
import LoanDetails from '@models/loan-details.model';
import { loanViewInclude } from '@root/serializers/loans.serializer';
import { assertOwnAssetOrVehicle } from '@services/accounts/assert-own-asset-or-vehicle';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { assertCategoryOwnedByUser } from '@services/categories/owned-category';
import { withTransaction } from '@services/common/with-transaction';
import { utcDayKey } from '@services/loans/anchor-day';
import { ensureUserCurrencyConnected } from '@services/sharing/auth/ensure-currency-connected.service';
import { assertTagsOwnedByUser } from '@services/tags/assert-tags-owned-by-user';

import type { CreateLoanBody } from './zod-schemas';

interface CreateLoanParams extends CreateLoanBody {
  userId: number;
}

const createLoanImpl = async (params: CreateLoanParams) => {
  const {
    userId,
    accountId = null,
    name,
    currencyCode: requestedCurrencyCode,
    loanType,
    interestRate,
    termMonths = null,
    startDate,
    paymentDayOfMonth = null,
    lenderName = null,
    accountNumber = null,
    securedByAccountId = null,
    countPrincipalAsSpending = true,
    paymentTagIds = [],
    defaultCategoryId = null,
  } = params;

  const attachedAccount = accountId === null ? null : await getAccountById({ userId, id: accountId });
  if (accountId !== null && attachedAccount === null) {
    throw new ValidationError({ message: t({ key: 'accounts.accountNotFound' }) });
  }
  // A bank-synced account keeps its own currency: the loan follows it.
  const currencyCode = attachedAccount?.currencyCode ?? requestedCurrencyCode;

  await assertOwnAssetOrVehicle({ userId, accountId: securedByAccountId, errorKey: 'loans.securedByInvalidAccount' });
  if (defaultCategoryId) await assertCategoryOwnedByUser({ userId, categoryId: defaultCategoryId });
  await ensureUserCurrencyConnected({ userId, currencyCode });
  const ownedPaymentTagIds = await assertTagsOwnedByUser({ userId, tagIds: paymentTagIds });

  // Every amount of the loan is held at the decimals of its currency.
  const {
    initialBalance,
    originalPrincipal,
    minPayment = null,
    plannedPayment = null,
    fixedPrincipal = null,
  } = await roundMoneyValues({
    values: {
      initialBalance: params.initialBalance,
      originalPrincipal: params.originalPrincipal,
      minPayment: params.minPayment,
      plannedPayment: params.plannedPayment,
      fixedPrincipal: params.fixedPrincipal,
    },
    userId,
    currencyCode,
    mode: 'half-up',
  });

  const now = new Date();

  // Loan balances are stored negative so net-worth aggregation picks them up
  // automatically; the API accepts a positive outstanding amount, flip here.
  const negativeBalance = initialBalance.negate();
  const refNegativeBalance = await calculateRefAmount({
    userId,
    definitionOwnerUserId: userId,
    amount: negativeBalance,
    baseCode: currencyCode,
    date: now,
  });

  const refOriginalPrincipal = await calculateRefAmount({
    userId,
    definitionOwnerUserId: userId,
    amount: originalPrincipal,
    baseCode: currencyCode,
    date: now,
  });

  const refMinPayment =
    minPayment === null
      ? null
      : await calculateRefAmount({
          userId,
          definitionOwnerUserId: userId,
          amount: minPayment,
          baseCode: currencyCode,
          date: now,
        });

  const refPlannedPayment =
    plannedPayment === null
      ? null
      : await calculateRefAmount({
          userId,
          definitionOwnerUserId: userId,
          amount: plannedPayment,
          baseCode: currencyCode,
          date: now,
        });

  const zero = Money.zero();

  const account =
    attachedAccount ??
    (await createAccountInDb({
      userId,
      name,
      currencyCode,
      accountCategory: ACCOUNT_CATEGORIES.loan,
      type: ACCOUNT_TYPES.system,
      initialBalance: negativeBalance,
      refInitialBalance: refNegativeBalance,
      creditLimit: zero,
      refCreditLimit: zero,
    }));

  if (!account) {
    throw new ValidationError({ message: t({ key: 'loans.createAccountFailed' }) });
  }

  if (attachedAccount) {
    const existing = await LoanDetails.findOne({ where: { accountId: attachedAccount.id } });
    if (existing) {
      throw new ValidationError({ message: t({ key: 'loans.createAccountFailed' }) });
    }
    await updateAccountById({ id: attachedAccount.id, userId, accountCategory: ACCOUNT_CATEGORIES.loan });
  }

  const created = await LoanDetails.create({
    accountId: account.id,
    userId,
    loanType,
    originalPrincipal,
    refOriginalPrincipal,
    interestRate,
    termMonths,
    startDate,
    // Anchor defaults to the creation date — the outstanding balance snapshot is
    // true as-of when the loan was entered into the system.
    balanceAnchorDate: utcDayKey({ date: now }),
    minPayment,
    refMinPayment,
    plannedPayment,
    refPlannedPayment,
    // 0 means "not set".
    fixedPrincipal: fixedPrincipal?.isZero() ? null : fixedPrincipal,
    paymentDayOfMonth,
    lenderName,
    accountNumber,
    securedByAccountId,
    countPrincipalAsSpending,
    defaultCategoryId,
    events: [],
  });
  if (ownedPaymentTagIds.length > 0) await created.$set('paymentTags', ownedPaymentTagIds);

  return created.reload({ include: loanViewInclude() });
};

export const createLoan = withTransaction(createLoanImpl);
