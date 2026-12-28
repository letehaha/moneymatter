import {
  isTwoLegTransfer,
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  PAYMENT_TYPES,
  type RecordId,
  RESOURCE_TYPES,
  SHARE_PERMISSIONS,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { roundTransactionMoney } from '@common/lib/round-transaction-money';
import { UnwrapPromise } from '@common/types';
import { Money } from '@common/types/money';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { NotFoundError, UnexpectedError, ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import * as Accounts from '@models/accounts.model';
import Categories from '@models/categories.model';
import LoanDetails from '@models/loan-details.model';
import Payees from '@models/payees.model';
import * as Transactions from '@models/transactions.model';
import * as UsersCurrencies from '@models/users-currencies.model';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { getOwnedUserDefaultCategoryId } from '@services/categories/owned-category';
import { isDeadlockError, isDeadlockRetryPending } from '@services/common/retry-on-deadlock';
import { assertCurrencyCodesVisible } from '@services/currencies/assert-currency-codes-visible';
import { dailyImportDetails } from '@services/import-export/core/daily-import-details';
import { applyLoanPaymentTags } from '@services/loans/apply-loan-payment-tags';
import { assertLoanPaymentAllowed } from '@services/loans/assert-loan-payment-allowed';
import {
  assertLoanPrincipalWithinPayment,
  roundLoanInterest,
} from '@services/loans/assert-loan-principal-within-payment';
import { applyPayeeCategorization } from '@services/payees/apply-categorization';
import { applyPayeeDefaultLocation } from '@services/payees/apply-default-location';
import { applyPayeeDefaultTags } from '@services/payees/apply-default-tags';
import { resolvePayeeForIncomingRow } from '@services/payees/resolve-payee-for-incoming-row';
import {
  assertSharedWritePhase1Guards,
  authorizeAccountWrite,
} from '@services/sharing/auth/authorize-account-write.service';
import { canUserAccessResource } from '@services/sharing/auth/can-user-access-resource.service';
import { ensureUserCurrencyConnected } from '@services/sharing/auth/ensure-currency-connected.service';
import { matchTransactionToSubscriptions } from '@services/subscriptions/matching-engine';
import { settlePeriodOnConfirm } from '@services/subscriptions/settle-period-on-match';
import { isAutomationEligible } from '@services/transaction-automations/eligibility';
import { runTransactionAutomations } from '@services/transaction-automations/run-automations';
import { ConnectionError, DatabaseError, UniqueConstraintError } from 'sequelize';
import { v4 as uuidv4 } from 'uuid';

import { withTransaction } from '../common/with-transaction';
import { createSingleRefund } from '../tx-refunds/create-single-refund.service';
import { assertLinkedAssetAllowed } from './assert-linked-asset-allowed';
import { resolveOppositeLegFields } from './opposite-leg';
import { syncPaymentLegs } from './payment-legs';
import { tryMergeIntoManual, tryMergeIntoPlanned } from './planned-matching';
import { assertPlannedCreateAllowed } from './planned-matching/assert-planned-invariants';
import { roundPositiveAmount } from './round-positive-amount';
import { setTransactionTags } from './set-transaction-tags';
import { manageSplits } from './splits';
import { linkTransactions } from './transactions-linking';
import type { CreateTransactionParams, UpdateTransactionParams } from './types';

/**
 * Errors that leave the open Postgres transaction aborted, so swallowing them would turn
 * COMMIT into a silent rollback. `UniqueConstraintError` is server-side but extends
 * `ValidationError`, not `DatabaseError`.
 */
export const abortsTransaction = (error: unknown) =>
  error instanceof DatabaseError || error instanceof UniqueConstraintError || error instanceof ConnectionError;

/**
 * The merge flags ride along on the tuple so every existing caller keeps destructuring
 * `[baseTx, oppositeTx]` untouched. Either one means the row merged into an existing one (a plan,
 * or a row the user typed by hand), so no new row was created and post-processing jobs must leave
 * it alone.
 */
type CreateTxResult = [baseTx: Transactions.default, oppositeTx?: Transactions.default] & {
  mergedIntoPlanned?: boolean;
  mergedIntoManual?: boolean;
};

/**
 * A caller-supplied `accountType` would let a hand-typed row claim to be bank data, which drives
 * the balance hooks. Provider and importer code passes its own type explicitly and keeps it. A real
 * row typed by the user is `system`; a planned one takes the account's type, so on a provider
 * account it waits for the sync to confirm it.
 */
const resolveAccountTypeForManualWrite = async ({
  accountId,
  accountOwnerUserId,
  isPlanned,
}: {
  accountId: string;
  accountOwnerUserId: number;
  isPlanned: boolean;
}): Promise<ACCOUNT_TYPES> => {
  if (!isPlanned) return ACCOUNT_TYPES.system;

  const account = await findOrThrowNotFound({
    query: Accounts.getAccountById({ id: accountId, userId: accountOwnerUserId }),
    message: t({ key: 'accounts.accountNotFoundForTransaction' }),
  });
  return account.type;
};

type CreateOppositeTransactionParams = [
  creationParams: (CreateTransactionParams | UpdateTransactionParams) & {
    time: Date;
    skipLoanOverpayAssert?: boolean;
  },
  baseTransaction: Transactions.default,
];

/**
 * Calculate oppositeTx based on baseTx amount and currency.
 *
 * *ref-transaction - transaction with ref-currency, means user's base currency
 *
 * 1. If source transaction is a ref-transaction, and opposite is non-ref,
 *    then opposite's refAmount should be the same as of source
 * 2. If source tx is a non-ref, and opposite is ref - then source's
 *    refAmount should be the same as opposite. We update its value right in that
 *    helper and return it back
 * 3. If both are ref, each refAmount is its own amount: a loan payment's loan leg
 *    can carry only the principal of the cash leg
 * 4. If both are non-ref, then each of them has separate refAmount. So we don't
 *    touch source tx, and calculate refAmount for opposite tx
 *
 */
export const calcTransferTransactionRefAmount = async ({
  userId,
  definitionOwnerUserId,
  baseTransaction,
  destinationAmount,
  oppositeTxCurrencyCode,
  baseCurrency,
  date,
}: {
  userId: number;
  /** Owner of the destination account, whose definition of its currency rounds the amount. */
  definitionOwnerUserId: number;
  baseTransaction: Transactions.default;
  destinationAmount: Money;
  oppositeTxCurrencyCode: string;
  baseCurrency?: UnwrapPromise<ReturnType<typeof UsersCurrencies.getBaseCurrency>>;
  date: Date;
}) => {
  if (!baseCurrency) {
    baseCurrency = await UsersCurrencies.getBaseCurrency({ userId });
  }

  const isSourceRef = baseTransaction.currencyCode === baseCurrency.currency.code;
  const isOppositeRef = oppositeTxCurrencyCode === baseCurrency.currency.code;

  let oppositeRefAmount: Money = destinationAmount;

  if (isSourceRef && !isOppositeRef) {
    oppositeRefAmount = baseTransaction.refAmount;
  } else if (!isSourceRef && isOppositeRef) {
    baseTransaction = await Transactions.updateTransactionById({
      id: baseTransaction.id,
      userId,
      refAmount: destinationAmount,
    });
    oppositeRefAmount = destinationAmount;
  } else if (!isSourceRef && !isOppositeRef) {
    oppositeRefAmount = await calculateRefAmount({
      userId,
      definitionOwnerUserId,
      amount: destinationAmount,
      baseCode: oppositeTxCurrencyCode,
      quoteCode: baseCurrency.currency.code,
      date,
    });
  }

  return {
    oppositeRefAmount,
    baseTransaction,
  };
};

/**
 * If previously the base tx wasn't transfer, so it was income or expense, we need to:
 *
 * 1. create an opposite tx
 * 2. generate "transferId" and put it to both transactions
 * 3. Calculate correct refAmount for both base and opposite tx. Logic is described down in the code
 */
export const createOppositeTransaction = async (params: CreateOppositeTransactionParams) => {
  const [creationParams, baseTransaction] = params;

  const {
    destinationAmount: requestedDestinationAmount,
    destinationAccountId,
    userId,
    transactionType,
  } = creationParams;

  if (!requestedDestinationAmount || !destinationAccountId) {
    throw new ValidationError({
      message: t({ key: 'transactions.missingRequiredFields' }),
    });
  }

  // Dest may belong to another user when the caller has a household membership (or per-resource
  // write share) on it. Auth + resolve owner here so opposite-tx fields can be scoped to the
  // *dest owner* — userId on the row, ref-currency, category — instead of leaking source-user
  // context onto someone else's account.
  const destAccess = await canUserAccessResource({
    userId,
    resourceType: RESOURCE_TYPES.account,
    resourceId: destinationAccountId,
    requiredPermission: SHARE_PERMISSIONS.write,
  });
  if (!destAccess.granted) {
    throw new NotFoundError({ message: t({ key: 'accounts.accountNotFoundForTransaction' }) });
  }
  const destOwnerUserId = destAccess.ownerUserId;
  const isCrossUser = destOwnerUserId !== baseTransaction.userId;

  // Loan-payment treatment keys off the destination account's *category*, not
  // the caller-supplied nature: any two-leg transfer into a loan account moves
  // the loan balance, so it must be stamped `transfer_to_loan` and pass the
  // overpay check. A `transfer_to_loan` label on a non-loan destination is a
  // caller bug — fail loudly.
  const destAccount = await Accounts.default.findOne({
    where: { id: destinationAccountId, userId: destOwnerUserId },
    attributes: ['accountCategory', 'currencyCode'],
  });
  if (!destAccount) {
    throw new NotFoundError({ message: t({ key: 'accounts.accountNotFoundForTransaction' }) });
  }
  const isLoanDestination = destAccount.accountCategory === ACCOUNT_CATEGORIES.loan;
  // A loan payment is an outflow: the base leg is the expense, the auto-created
  // loan-side leg is the income that pays the balance down. An income base
  // would invert both legs and grow the debt — reject it.
  if (isLoanDestination && transactionType === TRANSACTION_TYPES.income) {
    throw new ValidationError({
      message: t({ key: 'transactions.loanPaymentMustBeExpense' }),
    });
  }
  if (!isLoanDestination && creationParams.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan) {
    throw new ValidationError({
      message: t({ key: 'transactions.transferToLoanRequiresLoanDestination' }),
    });
  }
  if (isLoanDestination && creationParams.oppositeLeg?.categoryId === null) {
    throw new ValidationError({ message: t({ key: 'transactions.categoryRequired' }) });
  }
  const isSameCurrencyLoanPayment = isLoanDestination && destAccount.currencyCode === baseTransaction.currencyCode;
  const destinationAmount = await roundPositiveAmount({
    money: requestedDestinationAmount,
    userId: destOwnerUserId,
    currencyCode: destAccount.currencyCode,
    allowZero: isSameCurrencyLoanPayment,
  });
  const requestedInterest = creationParams.loanInterest ?? null;
  if (requestedInterest !== null && !isSameCurrencyLoanPayment) {
    const key = isLoanDestination
      ? 'transactions.loanInterestCrossCurrency'
      : 'transactions.loanInterestNotLoanPayment';
    throw new ValidationError({ message: t({ key }) });
  }
  const interestAmount = await roundLoanInterest({
    interest: requestedInterest,
    userId: destOwnerUserId,
    currencyCode: destAccount.currencyCode,
  });
  if (isSameCurrencyLoanPayment) {
    await assertLoanPrincipalWithinPayment({
      principal: destinationAmount,
      interest: interestAmount,
      paymentAmount: baseTransaction.amount,
      userId: destOwnerUserId,
      currencyCode: destAccount.currencyCode,
    });
  }
  // The nature is stamped onto both legs so loan-payment reporting can filter
  // on the label instead of joining via the destination account.
  const oppositeTransferNature = isLoanDestination
    ? TRANSACTION_TRANSFER_NATURE.transfer_to_loan
    : isTwoLegTransfer(creationParams.transferNature)
      ? creationParams.transferNature!
      : TRANSACTION_TRANSFER_NATURE.common_transfer;

  // `linkLoanPayments` validates the whole batch in one aggregate overpay check
  // and sets `skipLoanOverpayAssert` so the per-leg guard here doesn't
  // re-reject mid-batch as each linked leg moves the balance.
  if (isLoanDestination && !creationParams.skipLoanOverpayAssert) {
    await assertLoanPaymentAllowed({
      ownerUserId: destOwnerUserId,
      loanAccountId: destinationAccountId,
      newLegAmount: destinationAmount,
      // Both legs of a transfer share the date; the base tx carries it.
      paymentDate: baseTransaction.time,
    });
  }

  const loanDetails = isLoanDestination
    ? await LoanDetails.findOne({
        where: { accountId: destinationAccountId },
        attributes: ['countPrincipalAsSpending', 'defaultCategoryId'],
      })
    : null;

  // Only a same-currency payment has a known principal to leave out of spending. The loan's
  // default is the owner's choice, so another user's payment starts at true.
  let countPrincipalAsSpending: boolean | undefined;
  if (isLoanDestination) {
    countPrincipalAsSpending =
      destAccount.currencyCode !== baseTransaction.currencyCode ||
      (creationParams.countPrincipalAsSpending ??
        (isCrossUser ? true : (loanDetails?.countPrincipalAsSpending ?? true)));
  }

  // Categories are per-user, so a cross-user loan leg never copies the cash leg's category. A loan
  // payment saved without one is filed under the loan's default category, else the owner's default.
  let baseCategoryId: RecordId | null = baseTransaction.categoryId ?? null;
  let oppositeCategoryId = isCrossUser ? null : baseCategoryId;
  if (isLoanDestination) {
    if (isCrossUser) {
      baseCategoryId ??= await getOwnedUserDefaultCategoryId({ userId: baseTransaction.userId });
      oppositeCategoryId =
        loanDetails?.defaultCategoryId ?? (await getOwnedUserDefaultCategoryId({ userId: destOwnerUserId }));
    } else {
      baseCategoryId ??=
        loanDetails?.defaultCategoryId ?? (await getOwnedUserDefaultCategoryId({ userId: destOwnerUserId }));
      oppositeCategoryId = baseCategoryId;
    }
  }

  const { oppositeLeg } = creationParams;
  const ownFields =
    oppositeLeg &&
    (await resolveOppositeLegFields({
      details: oppositeLeg,
      ownerUserId: destOwnerUserId,
      otherOwnerUserId: userId,
    }));
  if (ownFields) {
    // A loan leg always has a category, so one left out still falls back to the loan's default.
    oppositeCategoryId =
      (ownFields.categoryId as RecordId | null | undefined) ?? (isLoanDestination ? oppositeCategoryId : null);
  }

  const transferId = uuidv4();

  let baseTx = await Transactions.updateTransactionById({
    id: baseTransaction.id,
    userId: baseTransaction.userId,
    transferId,
    transferNature: oppositeTransferNature,
    countPrincipalAsSpending,
    categoryId: baseCategoryId ?? undefined,
  });

  const { currency: oppositeTxCurrency, defaultPaymentType: destDefaultPaymentType } =
    await Accounts.getAccountCurrency({
      userId: destOwnerUserId,
      id: destinationAccountId,
    });

  const sourceUserBaseCurrency = await UsersCurrencies.getBaseCurrency({ userId });
  const destOwnerBaseCurrency = isCrossUser
    ? await UsersCurrencies.getBaseCurrency({ userId: destOwnerUserId })
    : sourceUserBaseCurrency;

  let oppositeRefAmount: Money;

  if (isCrossUser) {
    // Cross-user pairs deliberately *don't* share a refAmount: each leg's refAmount is in
    // its own owner's base currency. The same-user `calcTransferTransactionRefAmount` would
    // pull one of the two refs back into the other's base currency and corrupt accounting
    // on whichever side it overwrote. Calculate the opposite leg independently using the
    // dest owner's userId so their exchange-rate config drives the conversion.
    if (destOwnerBaseCurrency.currency.code === oppositeTxCurrency.code) {
      oppositeRefAmount = destinationAmount;
    } else {
      oppositeRefAmount = await calculateRefAmount({
        userId: destOwnerUserId,
        definitionOwnerUserId: destOwnerUserId,
        amount: destinationAmount,
        baseCode: oppositeTxCurrency.code,
        quoteCode: destOwnerBaseCurrency.currency.code,
        date: new Date(baseTransaction.time),
      });
    }
  } else {
    const result = await calcTransferTransactionRefAmount({
      userId,
      definitionOwnerUserId: destOwnerUserId,
      baseTransaction: baseTx,
      destinationAmount,
      oppositeTxCurrencyCode: oppositeTxCurrency.code,
      baseCurrency: sourceUserBaseCurrency,
      date: new Date(baseTransaction.time),
    });
    oppositeRefAmount = result.oppositeRefAmount;
    baseTx = result.baseTransaction;
  }

  const copiedFields = {
    note: baseTransaction.note,
    externalUrl: baseTransaction.externalUrl,
    externalReference: baseTransaction.externalReference,
    location: baseTransaction.location,
    // Not `isCrossUser`: it compares the row's creator, who may be a share recipient on the base account.
    // The caller always owns the base account here, so owning the destination means one owner for both legs.
    excludeFromStats: destAccess.isOwner && baseTransaction.excludeFromStats,
  };

  const oppositeTx = await Transactions.createTransaction({
    userId: destOwnerUserId,
    definitionOwnerUserId: destOwnerUserId,
    amount: destinationAmount,
    refAmount: oppositeRefAmount,
    ...(ownFields ? { ...ownFields, note: ownFields.note ?? undefined } : copiedFields),
    time: new Date(baseTransaction.time),
    transactionType:
      transactionType === TRANSACTION_TYPES.income ? TRANSACTION_TYPES.expense : TRANSACTION_TYPES.income,
    paymentType: ownFields?.paymentType ?? destDefaultPaymentType ?? baseTransaction.paymentType,
    accountId: destinationAccountId,
    categoryId: oppositeCategoryId ?? undefined,
    accountType: ACCOUNT_TYPES.system,
    currencyCode: oppositeTxCurrency.code,
    refCurrencyCode: destOwnerBaseCurrency.currency.code,
    transferNature: oppositeTransferNature,
    transferId,
    interestAmount,
    // `externalData` is a shared namespace, not import-only metadata — a synced row's
    // `balance`/`entryReference` or the balance-adjustment flag must NOT cross to the
    // opposite leg (bank sync reads the newest row's `balance` as authoritative, so
    // copying it here would corrupt the destination account's synced balance). Only
    // `importDetails` is safe to carry over, and only same-user: on a cross-user pair
    // the opposite tx belongs to someone else, who never ran this import.
    externalData:
      !isCrossUser && baseTransaction.externalData?.importDetails
        ? { importDetails: baseTransaction.externalData.importDetails }
        : undefined,
  });

  if (oppositeLeg?.tagIds?.length) {
    await setTransactionTags({ transaction: oppositeTx!, tagIds: oppositeLeg.tagIds, userId });
  }

  return { baseTx, oppositeTx: oppositeTx! };
};

/**
 * Creates transaction and updates account balance.
 */
export const createTransaction = withTransaction(
  async ({
    amount,
    commissionRate = Money.zero(),
    userId,
    accountId,
    transferNature,
    destinationTransactionId,
    refundsTargets,
    splits,
    tagIds,
    rawMerchantName,
    payeeId: callerPayeeId,
    payeeLocked: callerPayeeLocked,
    categoryIdIsExplicit = false,
    matchPlanned = false,
    matchManual = true,
    applyAutomations = false,
    importSource,
    paymentLegs,
    oppositeLeg,
    ...payload
  }: CreateTransactionParams): Promise<CreateTxResult> => {
    if (applyAutomations) payload.externalData = { ...payload.externalData, applyAutomations: true };
    if (importSource && !payload.isPlanned) {
      payload.externalData = {
        ...payload.externalData,
        importDetails: dailyImportDetails({ userId, source: importSource }),
      };
    }
    if (matchPlanned && paymentLegs?.length) {
      throw new ValidationError({ message: t({ key: 'transactions.paymentLegsNotAllowed' }) });
    }

    await assertCurrencyCodesVisible({
      userId,
      codes: [payload.originalCurrencyCode],
      allowedWithoutPlan: [payload.originalCurrencyCode],
    });

    try {
      // Captured before the coercion below, which would hide a non-positive amount from
      // the planned-row invariants.
      const requestedAmount = amount;

      // Detect negative amounts - this is a bug in the caller code
      // Transaction amounts should ALWAYS be positive, with transactionType determining expense/income
      if (amount.isNegative()) {
        const stack = new Error().stack;
        logger.error('Negative amount detected in createTransaction. This is a bug - amounts must be positive.', {
          amount: amount.toNumber(),
          userId,
          accountId,
          transactionType: payload.transactionType,
          stack,
        });
        amount = amount.abs();
      }

      const hasRefundLink = Boolean(refundsTargets?.length);
      if (hasRefundLink && transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer) {
        throw new ValidationError({
          message: t({ key: 'transactions.refundAndTransferNotAllowed' }),
        });
      }
      if (payload.loanInterest != null && (!isTwoLegTransfer(transferNature) || destinationTransactionId)) {
        throw new ValidationError({ message: t({ key: 'transactions.loanInterestNotLoanPayment' }) });
      }
      if (oppositeLeg && (!isTwoLegTransfer(transferNature) || destinationTransactionId)) {
        throw new ValidationError({ message: t({ key: 'transactions.oppositeLegNotAllowed' }) });
      }

      // Account-scoped auth: owners pass; recipients need `write`. The returned
      // `accountOwnerUserId` scopes downstream owner-only lookups (account row, category
      // set) so a shared-account write resolves correctly. Phase-1 guards block recipient
      // flows that need their own follow-up slices.
      const { isOwner, accountOwnerUserId } = await authorizeAccountWrite({
        userId,
        accountId,
      });
      assertSharedWritePhase1Guards({
        isOwner,
        involvesTransfer: isTwoLegTransfer(transferNature),
        involvesRefund: hasRefundLink,
      });
      await assertLinkedAssetAllowed({
        userId,
        isAccountOwner: isOwner,
        linkedAssetId: payload.linkedAssetId,
        transferNature,
      });

      if (payload.isPlanned) {
        await assertPlannedCreateAllowed({
          callerUserId: userId,
          accountId,
          amount: requestedAmount,
          transferNature,
          hasRefundLink,
          originalId: payload.originalId,
          destinationAccountId: payload.destinationAccountId,
          destinationAmount: payload.destinationAmount,
          destinationTransactionId,
        });
      }

      const accountType =
        payload.accountType ??
        (await resolveAccountTypeForManualWrite({
          accountId,
          accountOwnerUserId,
          isPlanned: Boolean(payload.isPlanned),
        }));

      if (payload.categoryId !== undefined && payload.categoryId !== null) {
        await findOrThrowNotFound({
          query: Categories.findOne({ where: { id: payload.categoryId, userId: accountOwnerUserId } }),
          message: 'Category not found or does not belong to user.',
        });
      }

      const { currency: defaultUserCurrency } = await UsersCurrencies.getCurrency({
        userId,
        isDefaultCurrency: true,
      });

      const { currency: generalTxCurrency, defaultPaymentType } = await Accounts.getAccountCurrency({
        userId: accountOwnerUserId,
        id: accountId,
      });
      const paymentType = payload.paymentType ?? defaultPaymentType ?? PAYMENT_TYPES.bankTransfer;

      // Recipients writing on a shared account whose currency they haven't connected
      // would otherwise trip `currencyNotConnected` inside the ref-amount lookup.
      // Auto-connect so the guard stays internal and not user-facing.
      if (!isOwner && generalTxCurrency.code !== defaultUserCurrency.code) {
        await ensureUserCurrencyConnected({
          userId,
          currencyCode: generalTxCurrency.code,
          definitionOwnerUserId: accountOwnerUserId,
        });
      }

      // Every figure the caller entered is rounded to the account currency's decimals once, here, so
      // the planned-row match, the split-sum check and the ref conversion below all see the amounts
      // the row will store.
      const roundedAmounts = await roundTransactionMoney({
        values: {
          amount,
          commissionRate,
          cashbackAmount: payload.cashbackAmount,
          originalAmount: payload.originalAmount,
        },
        userId,
        definitionOwnerUserId: accountOwnerUserId,
        currencyCode: generalTxCurrency.code,
        refCurrencyCode: undefined,
        originalCurrencyCode: payload.originalCurrencyCode,
      });
      amount = roundedAmounts.amount!;
      commissionRate = roundedAmounts.commissionRate!;
      payload.cashbackAmount = roundedAmounts.cashbackAmount;
      payload.originalAmount = roundedAmounts.originalAmount;

      if (payload.isPlanned && !amount.isPositive()) {
        throw new ValidationError({
          message: t({ key: 'transactions.amountBelowSmallestUnit', variables: { code: generalTxCurrency.code } }),
        });
      }

      if (transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer && !payload.isPlanned) {
        const matchParams = {
          accountId,
          amount,
          transactionType: payload.transactionType,
          currencyCode: generalTxCurrency.code,
          incoming: {
            time: payload.time ?? new Date(),
            note: payload.note,
            originalId: payload.originalId,
            externalData: payload.externalData,
            commissionRate,
            cashbackAmount: payload.cashbackAmount,
            originalAmount: payload.originalAmount,
            originalCurrencyCode: payload.originalCurrencyCode,
            accountType,
            rawMerchantName,
            externalUrl: payload.externalUrl,
            externalReference: payload.externalReference,
            location: payload.location,
          },
        };

        const mergedIntoPlanned = matchPlanned ? await tryMergeIntoPlanned(matchParams) : null;
        if (mergedIntoPlanned) {
          // The plan may already be linked to a subscription; confirming it is the payment.
          await settlePeriodOnConfirm({ transaction: mergedIntoPlanned, userId: accountOwnerUserId });

          const mergedResult: CreateTxResult = [mergedIntoPlanned];
          mergedResult.mergedIntoPlanned = true;
          return mergedResult;
        }

        const isIncomingBankRow = accountType !== ACCOUNT_TYPES.system && Boolean(payload.originalId);
        const mergedIntoManual =
          matchManual && isIncomingBankRow ? await tryMergeIntoManual({ ...matchParams, accountOwnerUserId }) : null;
        if (mergedIntoManual) {
          const mergedResult: CreateTxResult = [mergedIntoManual];
          mergedResult.mergedIntoManual = true;
          return mergedResult;
        }
      }

      // Resolve Payee for provider-sync rows. Caller-supplied `payeeId` wins
      // (manual UI assignment); otherwise extract from `rawMerchantName` only
      // when the row isn't locked. Transfers skip extraction entirely — they
      // model internal account moves, not merchant interactions.
      //
      // Both the caller-supplied id and the extraction are scoped to
      // `accountOwnerUserId`, not the caller — Payees belong to the account
      // owner just like Categories. On a shared-account write the recipient
      // must pick from the owner's payee list; their own private payees are
      // out of scope for rows that live on someone else's account.
      let resolvedPayeeId: string | null = null;
      if (callerPayeeId) {
        const ownedPayee = await Payees.findOne({
          where: { id: callerPayeeId, userId: accountOwnerUserId },
          attributes: ['id'],
        });
        if (!ownedPayee) {
          throw new NotFoundError({ message: t({ key: 'payees.notFound' }) });
        }
        resolvedPayeeId = callerPayeeId;
      }
      if (!callerPayeeLocked && !resolvedPayeeId && !isTwoLegTransfer(transferNature)) {
        resolvedPayeeId = await resolvePayeeForIncomingRow({
          ownerUserId: accountOwnerUserId,
          rawMerchantName,
          note: payload.note,
          failureLogMessage: 'Failed to resolve Payee during createTransaction; continuing without link',
        });
      }

      const generalTxParams: Transactions.CreateTransactionPayload & {
        time: Date;
      } = {
        ...payload,
        paymentType,
        time: payload.time ?? new Date(),
        amount,
        refAmount: amount,
        commissionRate,
        refCommissionRate: commissionRate,
        userId,
        definitionOwnerUserId: accountOwnerUserId,
        accountId,
        accountType,
        transferNature,
        currencyCode: generalTxCurrency.code,
        transferId: undefined,
        refCurrencyCode: defaultUserCurrency.code,
        payeeId: resolvedPayeeId,
        payeeLocked: callerPayeeLocked ?? false,
        excludeFromStats: Boolean(payload.excludeFromStats),
      };

      if (defaultUserCurrency.code !== generalTxCurrency.code) {
        generalTxParams.refAmount = await calculateRefAmount({
          userId,
          definitionOwnerUserId: accountOwnerUserId,
          amount: generalTxParams.amount,
          baseCode: generalTxCurrency.code,
          quoteCode: defaultUserCurrency.code,
          date: generalTxParams.time,
        });
        generalTxParams.refCommissionRate = await calculateRefAmount({
          userId,
          definitionOwnerUserId: accountOwnerUserId,
          amount: generalTxParams.commissionRate || Money.zero(),
          baseCode: generalTxCurrency.code,
          quoteCode: defaultUserCurrency.code,
          date: generalTxParams.time,
        });
      }

      const baseTransaction = await Transactions.createTransaction(generalTxParams);

      let transactions: CreateTxResult = [baseTransaction!];
      let createdTransferLegs: Awaited<ReturnType<typeof createOppositeTransaction>> | undefined;

      if (refundsTargets?.length) {
        // Sequential: each link's share check must see the ones created before it.
        for (const target of refundsTargets) {
          await createSingleRefund({
            userId,
            originalTxId: target.txId,
            refundTxId: baseTransaction!.id,
            splitId: target.splitId,
            amount: target.amount,
          });
        }
      } else if (isTwoLegTransfer(transferNature)) {
        logger.info('Transfer transaction creation');
        /**
         * If transaction is transfer between two accounts, add transferId to both
         * transactions to connect them, and use destinationAmount and destinationAccountId
         * for the second transaction.
         */

        if (destinationTransactionId) {
          /**
           * When "destinationTransactionId" is provided, we don't need to create an
           * opposite transaction, since it's expected to use the existing one.
           * We need to update the existing one, or fail the whole creation if it
           * doesn't exist
           */
          const result = await linkTransactions({
            userId,
            ids: [[baseTransaction!.id, destinationTransactionId]],
            ignoreBaseTxTypeValidation: true,
          });
          if (result[0]) {
            const [baseTx, oppositeTx] = result[0];
            transactions = [baseTx, oppositeTx];
          } else {
            logger.info('Cannot create transaction with provided params', {
              ids: [[baseTransaction!.id, destinationTransactionId]],
              result,
            });
            throw new UnexpectedError({ message: t({ key: 'transactions.cannotCreateWithParams' }) });
          }
        } else {
          const res = await createOppositeTransaction([
            {
              amount,
              userId,
              accountId,
              transferNature,
              time: payload.time ?? new Date(),
              ...payload,
              oppositeLeg,
            },
            baseTransaction!,
          ]);
          transactions = [res.baseTx, res.oppositeTx];
          createdTransferLegs = res;
        }
      }

      // Handle splits for non-transfer transactions
      if (splits && splits.length > 0 && !isTwoLegTransfer(transferNature)) {
        await manageSplits({
          transactionId: baseTransaction!.id,
          userId,
          accountOwnerUserId,
          splits,
          transactionAmount: amount,
          transactionCurrencyCode: generalTxCurrency.code,
          transactionTime: generalTxParams.time,
          transferNature,
        });
      }

      if (tagIds?.length) {
        await setTransactionTags({ transaction: baseTransaction!, tagIds, userId });
      }

      // After the tag write above, which replaces the row's tag set.
      if (createdTransferLegs) await applyLoanPaymentTags(createdTransferLegs);

      if (!isTwoLegTransfer(transferNature)) {
        try {
          await matchTransactionToSubscriptions({ transaction: baseTransaction!, userId });
        } catch (error) {
          if (abortsTransaction(error)) throw error;

          logger.error({
            message: `Failed to match transaction ${baseTransaction!.id} to subscriptions`,
            error: error as Error,
          });
        }
      }

      // An `enforce`-mode Payee's `defaultCategoryId` normally overrides even a
      // passed `categoryId` (the point of enforce mode; manual/bank-sync callers
      // rely on it). CSV/Wallet import opts out via `categoryIdIsExplicit`, where
      // the mapped-column category is authoritative. Inert without a `categoryId`,
      // so import rows with no mapped category still get enforce/hint.
      const skipPayeeCategorization =
        categoryIdIsExplicit && payload.categoryId !== undefined && payload.categoryId !== null;

      // User automations — after subscription matching (whose category wins) and before
      // payee categorization (which refuses to override `user_rule`). `isPlanned` is
      // load-bearing: `resolveAccountTypeForManualWrite` reports the provider type for a
      // manually created planned row on a connected account, which would read as eligible.
      if (
        isOwner &&
        isAutomationEligible({
          accountType,
          externalData: payload.externalData,
          transferNature,
          isPlanned: Boolean(payload.isPlanned),
        })
      ) {
        try {
          const applied = await runTransactionAutomations({
            transactionId: baseTransaction!.id,
            userId: accountOwnerUserId,
            skipSetCategory: skipPayeeCategorization,
          });
          if (applied) {
            transactions[0] = applied;
            // A set_payee action must drive the payee defaults below, not the extraction's payee.
            resolvedPayeeId = applied.payeeId;
          }
        } catch (error) {
          if (abortsTransaction(error)) throw error;

          logger.error({
            message: `Automations failed for tx ${baseTransaction!.id} (user ${accountOwnerUserId}); kept as-is`,
            error: error as Error,
          });
        }
      }

      // Auto-categorize via `payee_rule` — runs AFTER subscription matching so
      // subscription_rule wins on conflict. The helper itself handles the
      // mode-based meta stamping and the overridable-source precedence; we
      // just hand it the linked payeeId.
      //
      // Gated on `isOwner`: when a recipient writes on the owner's shared
      // account we resolve the payee from the owner's namespace but skip
      // categorization here. The row's account belongs to the owner, so the
      // owner's post-sync note fuzzy backfill (or a manual re-categorize) is
      // the appropriate actor for applying their categorization rules.
      // `applyPayeeCategorization` itself filters by `userId` against both
      // the Payee and the Transaction row, which doesn't fit a recipient
      // caller — short-circuiting here also keeps that helper's contract
      // narrow.
      if (isOwner && resolvedPayeeId && !isTwoLegTransfer(transferNature)) {
        if (!skipPayeeCategorization) {
          try {
            const updated = await applyPayeeCategorization({
              accountOwnerUserId,
              transactionId: baseTransaction!.id,
              payeeId: resolvedPayeeId,
            });
            if (updated) {
              transactions[0] = updated;
            }
          } catch (error) {
            logger.error({
              message: 'Failed to apply payee_rule categorization; leaving transaction uncategorized',
              error: error as Error,
            });
          }
        }

        // Payee default tags, add-only. An explicit `tagIds` (even `[]`) is the
        // final tag set only when the caller also picked the payee. A payee
        // resolved here was unknown to the caller, so its defaults merge on top.
        //
        // No catch-and-continue here: `applyPayeeDefaultTags` joins this
        // create's transaction via `withTransaction`, and a failed SQL
        // statement aborts the whole Postgres transaction — swallowing the
        // error would just poison every subsequent query before commit.
        // Letting it propagate keeps the create atomic and surfaces a real
        // error to the caller instead of silently dropping tags.
        if (tagIds === undefined || !callerPayeeId) {
          await applyPayeeDefaultTags({
            accountOwnerUserId,
            transactionId: baseTransaction!.id,
            payeeId: resolvedPayeeId,
          });
        }

        // Same "caller didn't mention it" contract as tags: an explicit `location`
        // (even null, the form's cleared state) is the client's final answer.
        if (payload.location === undefined) {
          const appliedLocation = await applyPayeeDefaultLocation({
            accountOwnerUserId,
            transactionId: baseTransaction!.id,
            payeeId: resolvedPayeeId,
          });
          if (appliedLocation) transactions[0]!.location = appliedLocation;
        }
      }

      // Last, so the linked rows copy the category and payee the steps above settled on.
      if (paymentLegs?.length) {
        await syncPaymentLegs({ userId, mainTxId: baseTransaction!.id, legs: paymentLegs });
      }

      return transactions;
    } catch (e) {
      if (process.env.NODE_ENV !== 'test' && !(isDeadlockError(e) && isDeadlockRetryPending())) {
        logger.error(e as Error);
      }
      throw e;
    }
  },
);
