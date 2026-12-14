import { ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES, isTwoLegTransfer } from '@bt/shared/types';
import { roundToCurrency } from '@common/lib/currency-precision';
import type { Money } from '@common/types/money';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { NotFoundError, ValidationError } from '@js/errors';
import { removeUndefinedKeys } from '@js/helpers';
import { logger } from '@js/utils/logger';
import * as Accounts from '@models/accounts.model';
import Categories from '@models/categories.model';
import Payees from '@models/payees.model';
import RefundTransactions from '@models/refund-transactions.model';
import Tags from '@models/tags.model';
import { deleteSplitsForTransaction } from '@models/transaction-splits.model';
import * as Transactions from '@models/transactions.model';
import * as UsersCurrencies from '@models/users-currencies.model';
import { getUserDefaultCategory } from '@models/users.model';
import {
  assertPreSeamManualRow,
  isManualRowOnSeamAccount,
  isPreSeamManualRow,
  SEAM_ACCOUNT_ATTRIBUTES,
} from '@services/accounts/seam';
import { getValuationTarget } from '@services/accounts/valuation-row';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { DOMAIN_EVENTS, eventBus } from '@services/common/event-bus';
import { assertCurrencyCodesVisible } from '@services/currencies/assert-currency-codes-visible';
import { applyLoanPaymentTags } from '@services/loans/apply-loan-payment-tags';
import { assertLoanEditAllowed } from '@services/loans/assert-loan-edit-allowed';
import {
  assertLoanPrincipalWithinPayment,
  roundLoanInterest,
} from '@services/loans/assert-loan-principal-within-payment';
import { deriveImpliedDestinationAmount } from '@services/loans/implied-destination-amount';
import {
  assertSharedWritePhase1Guards,
  assertTxWriteAccess,
} from '@services/sharing/auth/authorize-account-write.service';
import { ensureUserCurrencyConnected } from '@services/sharing/auth/ensure-currency-connected.service';
import { settlePeriodOnConfirm } from '@services/subscriptions/settle-period-on-match';
import * as refundsService from '@services/tx-refunds';
import { validateRefundLinks } from '@services/tx-refunds/validate-refund-links';

import { withTransaction } from '../../common/with-transaction';
import { assertLinkedAssetAllowed } from '../assert-linked-asset-allowed';
import { calcTransferTransactionRefAmount, createOppositeTransaction } from '../create-transaction';
import { getWritableTransactionById } from '../get-by-id';
import { buildManualCategorizationMeta } from '../manual-categorization-meta';
import { syncPaymentLegs } from '../payment-legs';
import {
  assertAccountCanHoldPlans,
  assertPlannedFlipAllowed,
  assertPlannedStandalone,
  assertPlannedWriteAllowed,
} from '../planned-matching/assert-planned-invariants';
import { roundPositiveAmount } from '../round-positive-amount';
import { manageSplits } from '../splits';
import { linkTransactions } from '../transactions-linking';
import { type UpdateTransactionParams } from '../types';
import { matchEditedTransactionToSubscriptions } from './match-edited-transaction-to-subscriptions';

/**
 * Resolved auth context computed once at the top of `updateTransaction`. Threaded into
 * helpers so that account/category lookups go against the *owner* and DB writes filter
 * by the *creator* (`prevData.userId`) — not the caller — when a recipient is editing
 * a shared-account transaction.
 */
interface UpdateAuthContext {
  callerUserId: number;
  accountOwnerUserId: number;
  txCreatorUserId: number;
  isOwner: boolean;
}

// Clears `importedFrom` on a row that changes account: a relink of the new account
// must not type it as a bank row. `originalId` stays, provider sync dedups on it.
const clearOriginalSourceProvider = ({ externalData }: { externalData: Transactions.default['externalData'] }) =>
  externalData?.originalSource
    ? { ...externalData, originalSource: { ...externalData.originalSource, importedFrom: null } }
    : undefined;

// Links saved under looser rules may fail `validateRefundLinks` now, so an edit that leaves
// refund-relevant state untouched must not be blocked by them.
const touchesRefundState = ({
  payload,
  prevData,
  baseTransaction,
}: {
  payload: UpdateTransactionParams;
  prevData: Transactions.default;
  baseTransaction: Transactions.default;
}) => {
  const prevSplits = prevData.splits ?? [];
  const nextSplits = payload.splits ?? [];
  const splitsChanged =
    payload.splits !== undefined &&
    (nextSplits.length !== prevSplits.length ||
      nextSplits.some(
        (split) => !prevSplits.some((prev) => prev.categoryId === split.categoryId && prev.amount.equals(split.amount)),
      ));

  return (
    payload.refundedByTxIds !== undefined ||
    payload.refundsTargets !== undefined ||
    splitsChanged ||
    (payload.amount !== undefined && !payload.amount.equals(prevData.amount)) ||
    baseTransaction.currencyCode !== prevData.currencyCode ||
    (payload.transactionType !== undefined && payload.transactionType !== prevData.transactionType) ||
    (payload.transferNature !== undefined && payload.transferNature !== prevData.transferNature) ||
    (payload.isPlanned !== undefined && payload.isPlanned !== prevData.isPlanned)
  );
};

const movesLedgerFields = ({
  payload,
  prevData,
}: {
  payload: UpdateTransactionParams;
  prevData: Transactions.default;
}) =>
  (payload.amount !== undefined && !payload.amount.equals(prevData.amount)) ||
  (payload.transactionType !== undefined && payload.transactionType !== prevData.transactionType) ||
  (payload.accountId !== undefined && payload.accountId !== prevData.accountId) ||
  (payload.transferNature !== undefined && payload.transferNature !== prevData.transferNature) ||
  (payload.time !== undefined && payload.time.getTime() !== new Date(prevData.time).getTime()) ||
  payload.isPlanned === true;

export const EXTERNAL_ACCOUNT_RESTRICTED_UPDATION_FIELDS = ['amount', 'time', 'transactionType', 'accountId'];

/**
 * 1. Do not allow editing specified fields
 * 2. Do now allow editing non-source transaction (TODO: except it's an external one)
 */
const validateTransaction = async (
  newData: UpdateTransactionParams,
  prevData: Transactions.default,
  ctx: UpdateAuthContext,
) => {
  if (newData.id !== prevData.id) throw new ValidationError({ message: t({ key: 'transactions.idCannotBeChanged' }) });

  // Check the account type, not the transaction type
  // A system transaction in a monobank account should be treated as external.
  // Auth has already been gated by the parent `updateTransaction`, so we look up the
  // account against the *owner's* userId (which equals the caller for owned txs).
  const account = await findOrThrowNotFound({
    query: Accounts.getAccountById({
      userId: ctx.accountOwnerUserId,
      id: prevData.accountId,
    }),
    message: t({ key: 'accounts.accountNotFoundForTransaction' }),
  });

  // A planned row holds user-entered intent, not provider data, so the provider-account
  // field locks stay off until it merges into a real transaction.
  const isExternalAccount = account.type !== ACCOUNT_TYPES.system && !prevData.isPlanned;

  if (isExternalAccount && EXTERNAL_ACCOUNT_RESTRICTED_UPDATION_FIELDS.some((field) => newData[field] !== undefined)) {
    if (newData.accountId !== undefined && newData.accountId !== prevData.accountId) {
      throw new ValidationError({
        message: t({
          key: isPreSeamManualRow({ account, transaction: prevData })
            ? 'transactions.moveAcrossBankLinkedAccount'
            : 'transactions.editReadonlyFields',
        }),
      });
    }
    assertPreSeamManualRow({ account, transaction: prevData, nextTime: newData.time });
  }

  if (
    newData.transactionType &&
    isExternalAccount &&
    newData.transactionType !== prevData.transactionType &&
    !isPreSeamManualRow({ account, transaction: prevData })
  ) {
    throw new ValidationError({
      message: t({ key: 'transactions.changeTypeNotAllowed' }),
    });
  }

  // Unchecking Planned claims the money has already moved. On a provider account only the
  // provider makes that claim, except for a manual row on a seam account: the model hook
  // admits it before the seam and refuses it from the link day on. A request that also
  // moves the row is judged on where it lands, which `updateTransaction` checks.
  const isMovingToAnotherAccount = Boolean(newData.accountId && newData.accountId !== prevData.accountId);

  if (
    newData.isPlanned === false &&
    prevData.isPlanned &&
    account.type !== ACCOUNT_TYPES.system &&
    !isMovingToAnotherAccount &&
    !isManualRowOnSeamAccount({ account, transaction: prevData })
  ) {
    throw new ValidationError({
      message: t({ key: 'transactions.plannedUnflipOnConnectedAccount' }),
    });
  }

  if (newData.refundedByTxIds !== undefined && newData.refundsTargets !== undefined) {
    throw new ValidationError({
      message: t({ key: 'transactions.bothRefundFieldsNotAllowed' }),
    });
  }

  if (
    prevData.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio ||
    prevData.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_venture
  ) {
    throw new ValidationError({
      message: t({ key: 'transactions.cannotEditPortfolioLinkedTransaction' }),
    });
  }

  await assertLoanEditAllowed({
    newData,
    prevData,
    callerUserId: ctx.callerUserId,
    accountOwnerUserId: ctx.accountOwnerUserId,
  });

  // We doesn't allow users to change non-source trasnaction for several reasons:
  // 1. Most importantly – to make things simpler. For now there's no case that
  //    exactly non-source tx should be changed, so it's just easier to not
  //    code that logic
  // 2. To keep `refAmount` calculation correct abd be tied exactly to source tx.
  //    Otherwise we will need to code additional logic to handle that
  // For now keep that logic only for system transactions
  // if (
  //   prevData.accountType === ACCOUNT_TYPES.system &&
  //   prevData.transferNature === TRANSACTION_TRANSFER_NATURE.common_transfer &&
  //   prevData.transactionType !== TRANSACTION_TYPES.expense
  // ) {
  //   throw new ValidationError({
  //     message: 'You cannot edit non-primary transfer transaction',
  //   });
  // }
};

const makeBasicBaseTxUpdation = async (
  newData: UpdateTransactionParams,
  prevData: Transactions.default,
  ctx: UpdateAuthContext,
) => {
  const { currency: defaultUserCurrency } = await UsersCurrencies.getCurrency({
    userId: ctx.callerUserId,
    isDefaultCurrency: true,
  });

  // Check the account type, not the transaction type
  const account = await Accounts.getAccountById({
    userId: ctx.accountOwnerUserId,
    id: prevData.accountId,
  });

  // Planned rows stay editable like manual ones until they merge — see `validateTransaction`.
  const isSystemAccount =
    account?.type === ACCOUNT_TYPES.system ||
    prevData.isPlanned ||
    (!!account && isPreSeamManualRow({ account, transaction: prevData }));

  // Never update "transactionType" of non-system transactions. Just an additional guard
  const transactionType = isSystemAccount ? newData.transactionType : prevData.transactionType;

  // `amount` and `refAmount` stay out of the payload until the edit changes them (below): the
  // model rounds whatever money it is handed, which would rewrite a stored amount that
  // carries more decimals than its currency now allows on a note-only edit.
  const baseTransactionUpdateParams: Transactions.UpdateTransactionByIdParams & {
    currencyCode: string;
    time: Date;
  } = {
    id: newData.id,
    note: newData.note,
    externalUrl: newData.externalUrl,
    externalReference: newData.externalReference,
    location: newData.location,
    time: newData.time ?? prevData.time,
    // The where-clause filter on Transactions.update needs the *creator's* userId
    // (the row's actual `userId`), not the caller. They differ when a recipient
    // edits an owner-created transaction with `transactionsWriteScope: 'all'`.
    userId: ctx.txCreatorUserId,
    definitionOwnerUserId: ctx.accountOwnerUserId,
    // The original currency was checked as visible to the caller, so it rounds with the caller's definition.
    originalCurrencyOwnerUserId: ctx.callerUserId,
    transactionType,
    paymentType: newData.paymentType,
    accountId: newData.accountId,
    categoryId: newData.categoryId,
    transferNature: newData.transferNature,
    currencyCode: prevData.currencyCode,
    refundLinked: prevData.refundLinked,
    isPlanned: newData.isPlanned,
    excludeFromStats: newData.excludeFromStats,
    linkedAssetId: newData.linkedAssetId,
    // A changed link starts counted in the new asset's totals unless the same request sets the flag.
    excludeFromAssetTotals:
      newData.excludeFromAssetTotals ??
      (newData.linkedAssetId !== undefined && newData.linkedAssetId !== prevData.linkedAssetId ? false : undefined),
    countPrincipalAsSpending: newData.countPrincipalAsSpending,
    originalAmount: newData.originalAmount,
    originalCurrencyCode: newData.originalCurrencyCode,
  };

  // Only a real category change restamps the row — re-sending the same category, or
  // editing anything else, must keep whatever source already categorized it.
  if (newData.categoryId !== undefined && newData.categoryId !== prevData.categoryId) {
    baseTransactionUpdateParams.categorizationMeta = buildManualCategorizationMeta({
      categoryId: newData.categoryId,
      defaultCategoryId: await getUserDefaultCategory({ id: ctx.accountOwnerUserId }),
    });
  }

  // Manual Payee assign/clear from the UI also implicitly locks the row so
  // future provider syncs won't revert it. The controller can still pass
  // `payeeLocked` explicitly for transfer-conversion flows.
  //
  // Validate non-null payeeId against the *account owner*, mirroring the
  // category-scoping pattern (see `categoryId` lookup above). Payees are
  // owned by the account holder, so on a shared-account write the recipient
  // must pick from the owner's payee list. The DB FK only references
  // `Payees(id)` — without this scope check a caller could stamp a foreign
  // Payee onto an owner's row.
  if (newData.payeeId !== undefined) {
    if (newData.payeeId !== null) {
      const ownedPayee = await Payees.findOne({
        where: { id: newData.payeeId, userId: ctx.accountOwnerUserId },
        attributes: ['id'],
      });
      if (!ownedPayee) {
        throw new NotFoundError({ message: t({ key: 'payees.notFound' }) });
      }
    }
    baseTransactionUpdateParams.payeeId = newData.payeeId;
    baseTransactionUpdateParams.payeeLocked = true;
  }
  if (newData.payeeLocked !== undefined) {
    baseTransactionUpdateParams.payeeLocked = newData.payeeLocked;
  }

  const isBaseTxAccountChanged = newData.accountId && newData.accountId !== prevData.accountId;

  if (isBaseTxAccountChanged) {
    // Since accountId is changed, we need to change currency too. The destination
    // account's owner equals the caller in the owner case (the only case where
    // changing accountId is allowed in Phase 1; recipients are blocked at the entry).
    const destinationAccount = await findOrThrowNotFound({
      query: Accounts.getAccountCurrency({
        userId: ctx.callerUserId,
        id: newData.accountId!,
      }),
      message: t({ key: 'accounts.accountNotFoundForTransaction' }),
    });

    baseTransactionUpdateParams.currencyCode = destinationAccount.currency.code;

    const staysPlanned = newData.isPlanned ?? prevData.isPlanned;

    if (destinationAccount.type !== ACCOUNT_TYPES.system && !staysPlanned) {
      throw new ValidationError({ message: t({ key: 'transactions.moveAcrossBankLinkedAccount' }) });
    }

    baseTransactionUpdateParams.accountType = destinationAccount.type;

    baseTransactionUpdateParams.externalData = clearOriginalSourceProvider({ externalData: prevData.externalData });
  }

  // The amount the row holds after this edit; only a changed amount or currency is written back.
  let effectiveAmount = prevData.amount;

  if (newData.amount !== undefined || isBaseTxAccountChanged) {
    // Rounded to the decimals of the currency the row ends up in, before it doubles as the
    // reference amount of a row already in the base currency.
    effectiveAmount = await roundToCurrency({
      money: newData.amount ?? prevData.amount,
      userId: ctx.accountOwnerUserId,
      currencyCode: baseTransactionUpdateParams.currencyCode,
      mode: 'half-up',
    });
    baseTransactionUpdateParams.amount = effectiveAmount;
    baseTransactionUpdateParams.refAmount = effectiveAmount;
  }

  if (defaultUserCurrency.code !== baseTransactionUpdateParams.currencyCode) {
    baseTransactionUpdateParams.refAmount = await calculateRefAmount({
      userId: newData.userId,
      definitionOwnerUserId: ctx.accountOwnerUserId,
      amount: effectiveAmount,
      baseCode: baseTransactionUpdateParams.currencyCode,
      quoteCode: defaultUserCurrency.code,
      date: baseTransactionUpdateParams.time,
    });
  }

  const removeRefunds = (refunds: RefundTransactions[]) =>
    Promise.all(
      refunds.map((refund) =>
        refundsService.removeRefundLink({
          originalTxId: refund.originalTxId,
          refundTxId: refund.refundTxId,
          userId: newData.userId,
        }),
      ),
    );

  // Track pending refund operations to execute AFTER transaction update
  // This ensures createSingleRefund validates against the NEW amount and currency
  let pendingRefundOperation: (() => Promise<void>) | null = null;

  if (newData.refundedByTxIds !== undefined) {
    const refundsShouldBeRemoved = prevData.refundLinked && newData.refundedByTxIds === null;
    const refundedByTxIds = newData.refundedByTxIds ?? [];

    if (refundsShouldBeRemoved || refundedByTxIds.length) {
      const previousRefunds = await refundsService.getRefundsForTransactionById({
        userId: newData.userId,
        transactionId: newData.id,
      });
      const previousAsOriginal = previousRefunds.filter((refund) => refund.originalTxId === newData.id);
      await removeRefunds(previousRefunds);

      baseTransactionUpdateParams.refundLinked = refundedByTxIds.length > 0;

      if (refundedByTxIds.length) {
        // Recreated rather than kept so the structural checks run against the updated row;
        // a re-listed refund keeps its share and split.
        pendingRefundOperation = async () => {
          // Sequential: each link's running-sum check must see the ones created before it.
          for (const { txId, amount } of refundedByTxIds) {
            const previousLink = previousAsOriginal.find((refund) => refund.refundTxId === txId);
            await refundsService.createSingleRefund({
              originalTxId: newData.id,
              refundTxId: txId,
              userId: newData.userId,
              splitId: previousLink?.splitId ?? undefined,
              amount: amount === undefined ? (previousLink?.amount ?? null) : amount,
            });
          }
        };
      }
    }
  } else if (newData.refundsTargets !== undefined) {
    const refundsTargets = newData.refundsTargets ?? [];
    const targetsShouldBeRemoved = prevData.refundLinked && newData.refundsTargets === null;

    if (targetsShouldBeRemoved || refundsTargets.length) {
      const previousRefunds = await refundsService.getRefundsForTransactionById({
        userId: newData.userId,
        transactionId: newData.id,
      });
      await removeRefunds(previousRefunds);

      if (targetsShouldBeRemoved) baseTransactionUpdateParams.refundLinked = false;
      if (refundsTargets.length) {
        baseTransactionUpdateParams.refundLinked = true;
        pendingRefundOperation = async () => {
          // Sequential: each link's amount check must see the ones created before it.
          for (const target of refundsTargets) {
            await refundsService.createSingleRefund({
              originalTxId: target.txId,
              refundTxId: newData.id,
              userId: newData.userId,
              splitId: target.splitId ?? undefined,
              amount: target.amount,
            });
          }
        };
      }
    }
  }

  // Update the transaction first
  const baseTransaction = await Transactions.updateTransactionById(baseTransactionUpdateParams);

  // Now create refund links (validates against the UPDATED refAmount)
  if (pendingRefundOperation) {
    await pendingRefundOperation();
  }

  return baseTransaction;
};

type HelperFunctionsArgs = [UpdateTransactionParams, Transactions.default, Transactions.default];

/**
 * If previously the base tx was transfer, we need to:
 *
 * 1. Find opposite tx to get access to old tx data
 * 2. Update opposite tx data
 */
const updateTransferTransaction = async (params: HelperFunctionsArgs) => {
  const [newData, prevData] = params;
  let [, , baseTransaction] = params;

  const {
    userId,
    amount,
    destinationAmount,
    note,
    externalUrl,
    externalReference,
    location,
    time,
    paymentType,
    destinationAccountId,
    categoryId,
  } = newData;

  // Orphaned transfer leg: flagged as a transfer but `transferId` was cleared, so it has
  // no pair to update. Querying `findAll({ transferId: null })` would match every other
  // null-transferId row in the DB and pick a bogus "opposite" (which then trips the auth
  // gate below and surfaces as a misleading "opposite not found"). Skip opposite handling
  // and keep just the base update that already ran upstream.
  if (!prevData.transferId) {
    return { baseTx: baseTransaction, oppositeTx: undefined, isDestinationAccountChanged: false };
  }

  // Fetch the opposite without a userId filter — on a shared-account transfer, the two
  // sides can belong to different users (recipient links owner-authored tx with their own).
  // The auth gate immediately below verifies the caller has `write` on the opposite's
  // parent account before any mutation runs.
  const oppositeTx = (
    await Transactions.default.findAll({
      where: { transferId: prevData.transferId },
    })
  ).find((item) => item.id !== newData.id);

  if (!oppositeTx) {
    throw new NotFoundError({
      message: t({ key: 'transactions.oppositeTransactionNotFound' }),
    });
  }

  const { ownerUserId: oppositeOwnerUserId } = await assertTxWriteAccess({
    userId,
    tx: oppositeTx,
    notFoundKey: 'transactions.oppositeTransactionNotFound',
  });

  const isDestinationAccountChanged = Boolean(destinationAccountId) && destinationAccountId !== oppositeTx.accountId;

  let updateOppositeTxParams = removeUndefinedKeys({
    id: oppositeTx.id,
    // Use the opposite tx's actual creator userId — the underlying model layer scopes its
    // UPDATE by `(id, userId)`, and for cross-user transfers the caller doesn't own the
    // opposite row. Auth on this account has already been verified above.
    userId: oppositeTx.userId,
    amount: destinationAmount !== undefined ? destinationAmount : undefined,
    refAmount: baseTransaction.refAmount,
    accountId: destinationAccountId,
    note,
    externalUrl,
    externalReference,
    location,
    time,
    paymentType,
    categoryId,
    currencyCode: oppositeTx.currencyCode,
    externalData: isDestinationAccountChanged
      ? clearOriginalSourceProvider({ externalData: oppositeTx.externalData })
      : undefined,
  });

  if (destinationAccountId && isDestinationAccountChanged) {
    // Since destinationAccountId is changed, we need to change currency too
    const destinationAccount = await Accounts.getAccountCurrency({ userId, id: destinationAccountId });
    const oppositeTxCurrency = destinationAccount.currency;

    // Both ends are judged by the account's current type: the opposite leg may neither
    // leave a bank-linked account nor land on one.
    if (await Accounts.isBankLinkedAccount({ id: oppositeTx.accountId })) {
      throw new ValidationError({ message: t({ key: 'transactions.oppositeLegOnBankAccount' }) });
    }
    if (destinationAccount.type !== ACCOUNT_TYPES.system) {
      throw new ValidationError({ message: t({ key: 'transactions.moveAcrossBankLinkedAccount' }) });
    }

    updateOppositeTxParams = {
      ...updateOppositeTxParams,
      currencyCode: oppositeTxCurrency.code,
    };
  }

  // A moved leg lands on an account of the caller's (looked up by `userId` above). The leg's author may
  // not hold the account owner's custom currency, so its amounts round at the owner's definition.
  const destinationOwnerUserId = isDestinationAccountChanged ? userId : oppositeOwnerUserId;

  // With different currencies there is no exchange rate to assume, so the
  // caller must provide destinationAmount explicitly.
  if (destinationAmount === undefined) {
    const impliedDestinationAmount = deriveImpliedDestinationAmount({
      baseAmount: amount,
      destinationAmount,
      baseLegCurrencyCode: baseTransaction.currencyCode,
      destinationLegCurrencyCode: updateOppositeTxParams.currencyCode,
      currentBaseLeg: prevData,
      currentDestinationLeg: oppositeTx,
      transferNature: prevData.transferNature,
    });
    if (impliedDestinationAmount === undefined && amount !== undefined) {
      throw new ValidationError({
        message: t({ key: 'transactions.destinationAmountRequiredCrossCurrency' }),
      });
    }
    if (impliedDestinationAmount !== undefined) updateOppositeTxParams.amount = impliedDestinationAmount;
  }

  const isLoanPayment = prevData.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan;
  const isSameCurrencyPair = baseTransaction.currencyCode === updateOppositeTxParams.currencyCode;

  // An entered destination amount must stay positive; one mirrored from a zero base amount may be zero.
  if (destinationAmount !== undefined) {
    updateOppositeTxParams.amount = await roundPositiveAmount({
      money: destinationAmount,
      userId: destinationOwnerUserId,
      currencyCode: updateOppositeTxParams.currencyCode,
      allowZero: isLoanPayment && isSameCurrencyPair,
    });
  } else if (updateOppositeTxParams.amount !== undefined || isDestinationAccountChanged) {
    updateOppositeTxParams.amount = await roundToCurrency({
      money: updateOppositeTxParams.amount ?? oppositeTx.amount,
      userId: destinationOwnerUserId,
      currencyCode: updateOppositeTxParams.currencyCode,
      mode: 'half-up',
    });
  }

  // A bank leg keeps its own time and amount: an edit that changes them is refused, and
  // values only resent unchanged are not copied onto it.
  if (oppositeTx.accountType !== ACCOUNT_TYPES.system) {
    const changesBankLeg =
      (time !== undefined && +time !== +prevData.time) ||
      (amount !== undefined && !baseTransaction.amount.equals(prevData.amount)) ||
      (destinationAmount !== undefined && !updateOppositeTxParams.amount?.equals(oppositeTx.amount));
    if (changesBankLeg) throw new ValidationError({ message: t({ key: 'transactions.oppositeLegOnBankAccount' }) });
    delete updateOppositeTxParams.time;
    delete updateOppositeTxParams.amount;
  }

  // A manual leg on a bank-linked account may only change within its pre-seam history.
  const changesOppositeLeg =
    (time !== undefined && +time !== +oppositeTx.time) ||
    (updateOppositeTxParams.amount !== undefined && !updateOppositeTxParams.amount.equals(oppositeTx.amount));
  if (oppositeTx.accountType === ACCOUNT_TYPES.system && changesOppositeLeg) {
    const oppositeAccount = await findOrThrowNotFound({
      query: Accounts.default.findByPk(oppositeTx.accountId, { attributes: [...SEAM_ACCOUNT_ATTRIBUTES] }),
      message: t({ key: 'accounts.accountNotFoundForTransaction' }),
    });
    if (oppositeAccount.type !== ACCOUNT_TYPES.system) {
      assertPreSeamManualRow({
        account: oppositeAccount,
        transaction: oppositeTx,
        nextTime: time,
        isOppositeLeg: true,
      });
    }
  }

  // Effective post-update amount of the destination leg. Falls back to the
  // stored opposite amount so the refAmount recompute always receives a real
  // value even when the edit doesn't touch amounts (e.g. a note-only edit).
  const effectiveDestinationAmount = updateOppositeTxParams.amount ?? oppositeTx.amount;

  if (newData.loanInterest != null && !(isLoanPayment && isSameCurrencyPair)) {
    const key = isLoanPayment ? 'transactions.loanInterestCrossCurrency' : 'transactions.loanInterestNotLoanPayment';
    throw new ValidationError({ message: t({ key }) });
  }
  let interest: Money | null;
  if (newData.loanInterest !== undefined) {
    interest = await roundLoanInterest({
      interest: newData.loanInterest,
      userId: destinationOwnerUserId,
      currencyCode: updateOppositeTxParams.currencyCode,
    });
  } else if (isSameCurrencyPair) {
    interest = (prevData.transactionType === TRANSACTION_TYPES.income ? prevData : oppositeTx).interestAmount;
  } else {
    interest = null;
  }

  // An edit that leaves amounts, currencies, interest and the loan alone keeps a stored pair valid as it is.
  const changesPair =
    isDestinationAccountChanged ||
    baseTransaction.currencyCode !== prevData.currencyCode ||
    !baseTransaction.amount.equals(prevData.amount) ||
    !effectiveDestinationAmount.equals(oppositeTx.amount) ||
    newData.loanInterest !== undefined;
  if (changesPair && isLoanPayment && !isSameCurrencyPair && effectiveDestinationAmount.isZero()) {
    throw new ValidationError({ message: t({ key: 'transactions.destinationAmountRequiredCrossCurrency' }) });
  }
  if (changesPair && isLoanPayment && isSameCurrencyPair) {
    await assertLoanPrincipalWithinPayment({
      principal: effectiveDestinationAmount,
      interest,
      paymentAmount: baseTransaction.amount,
      userId: destinationOwnerUserId,
      currencyCode: updateOppositeTxParams.currencyCode,
    });
  }

  const { oppositeRefAmount, baseTransaction: updatedBaseTransaction } = await calcTransferTransactionRefAmount({
    userId,
    definitionOwnerUserId: destinationOwnerUserId,
    baseTransaction,
    destinationAmount: effectiveDestinationAmount,
    oppositeTxCurrencyCode: updateOppositeTxParams.currencyCode,
    date: baseTransaction.time,
  });

  updateOppositeTxParams.refAmount = oppositeRefAmount;
  baseTransaction = updatedBaseTransaction;

  let destinationTransaction = await Transactions.updateTransactionById({
    ...updateOppositeTxParams,
    definitionOwnerUserId: destinationOwnerUserId,
  });

  // Only a same-currency pair has a known principal, so a cross-currency payment counts in full.
  const cashLeg = [baseTransaction, destinationTransaction].find(
    (leg) =>
      leg.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan &&
      leg.transactionType === TRANSACTION_TYPES.expense,
  );
  if (
    cashLeg &&
    !cashLeg.countPrincipalAsSpending &&
    baseTransaction.currencyCode !== destinationTransaction.currencyCode
  ) {
    const reset = await Transactions.updateTransactionById({
      id: cashLeg.id,
      userId: cashLeg.userId,
      countPrincipalAsSpending: true,
    });
    if (cashLeg === baseTransaction) baseTransaction = reset;
    else destinationTransaction = reset;
  }

  const loanLeg = isLoanPayment
    ? [baseTransaction, destinationTransaction].find((leg) => leg.transactionType === TRANSACTION_TYPES.income)
    : undefined;
  const changesInterest =
    loanLeg && (interest === null ? loanLeg.interestAmount !== null : !loanLeg.interestAmount?.equals(interest));
  if (loanLeg && changesInterest) {
    const updated = await Transactions.updateTransactionById({
      id: loanLeg.id,
      userId: loanLeg.userId,
      interestAmount: interest,
    });
    if (loanLeg === baseTransaction) baseTransaction = updated;
    else destinationTransaction = updated;
  }

  return { baseTx: baseTransaction, oppositeTx: destinationTransaction, isDestinationAccountChanged };
};

/**
 * If right now base tx is not transfer, but previously it was one, we need to:
 *
 * 1. unlink old opposite tx (remove transferId and set transferNature to not_transfer)
 * 2. remove "transferId" from base tx
 */
const unlinkOppositeTransaction = async (params: HelperFunctionsArgs) => {
  const [newData, prevData, baseTransaction] = params;

  // Orphaned transfer leg: `transferId` was cleared, so there's no pair to unlink. Querying
  // `findAll({ transferId: null })` would match unrelated rows (including other users') and
  // pick a bogus "opposite" — failing the auth gate (spurious 404) or, if writable, mutating
  // an unrelated row. Only the base tx needs clearing. See `updateTransferTransaction`.
  if (prevData.transferId) {
    // Cross-user safe fetch — see `updateTransferTransaction` for the rationale.
    const notBaseTransaction = (
      await Transactions.default.findAll({
        where: { transferId: prevData.transferId },
      })
    ).find((item) => item.id !== newData.id);

    if (notBaseTransaction) {
      await assertTxWriteAccess({
        userId: newData.userId,
        tx: notBaseTransaction,
        notFoundKey: 'transactions.oppositeTransactionNotFound',
      });

      await Transactions.updateTransactionById({
        id: notBaseTransaction.id,
        userId: notBaseTransaction.userId,
        transferId: null,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      });
    }
  }

  // Return the refreshed row — callers hold a stale `baseTransaction` snapshot
  // and need the cleared transferId/transferNature for the API response.
  return Transactions.updateTransactionById({
    id: baseTransaction.id,
    userId: baseTransaction.userId,
    transferId: null,
    transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
  });
};

const isUpdatingTransferTx = (payload: UpdateTransactionParams, prevData: Transactions.default) => {
  // nature label only affects reporting; the bookkeeping path is identical for both transfer kinds.
  const stillTransfer = payload.transferNature === undefined && isTwoLegTransfer(prevData.transferNature);

  // Previously was transfer, now also transfer
  const updatingTransfer = isTwoLegTransfer(payload.transferNature) && isTwoLegTransfer(prevData.transferNature);

  return stillTransfer || updatingTransfer;
};

const isCreatingTransfer = (payload: UpdateTransactionParams, prevData: Transactions.default) => {
  return (
    isTwoLegTransfer(payload.transferNature) && prevData.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer
  );
};

const isDiscardingTransfer = (payload: UpdateTransactionParams, prevData: Transactions.default) => {
  return (
    payload.transferNature !== undefined &&
    !isTwoLegTransfer(payload.transferNature) &&
    isTwoLegTransfer(prevData.transferNature)
  );
};

/**
 * Updates transaction and updates account balance.
 */
export const updateTransaction = withTransaction(
  async (
    payload: UpdateTransactionParams,
  ): Promise<[baseTx: Transactions.default, oppositeTx?: Transactions.default]> => {
    try {
      await assertCurrencyCodesVisible({
        userId: payload.userId,
        codes: [payload.originalCurrencyCode],
        allowedWithoutPlan: [payload.originalCurrencyCode],
      });

      // Single fetch + write-authorization gate. `getWritableTransactionById` throws 404
      // when the caller has no claim, 401 when scope: 'own' is violated. Returns a
      // pre-resolved `authCtx` so this service doesn't reassemble auth primitives.
      const { tx: prevData, ctx: authCtx } = await getWritableTransactionById({
        id: payload.id,
        userId: payload.userId,
        include: Transactions.prepareTXInclude({ includeSplits: true }),
      });

      const ctx: UpdateAuthContext = {
        callerUserId: payload.userId,
        accountOwnerUserId: authCtx.accountOwnerUserId,
        txCreatorUserId: prevData.userId,
        isOwner: authCtx.isOwner,
      };

      assertPlannedWriteAllowed({ transaction: prevData, callerUserId: payload.userId });

      // A leg copies its main row, so an edit made here would be overwritten.
      if (prevData.paymentParentId) {
        throw new ValidationError({ message: t({ key: 'transactions.paymentLegEditThroughMain' }) });
      }

      // A valuation's amount is derived from its target, so only "Set value" may move it.
      if (getValuationTarget({ transaction: prevData }) && movesLedgerFields({ payload, prevData })) {
        throw new ValidationError({ message: t({ key: 'transactions.valuationReadonlyFields' }) });
      }

      if (payload.isPlanned === true && !prevData.isPlanned) {
        await assertPlannedFlipAllowed({ transaction: prevData, callerUserId: payload.userId });
      }

      // A row that ends up planned must satisfy the create-time invariants, whether it was
      // planned before or flips in this request: the same edit can move it onto an account
      // whose balance is replayed from its transactions, or pair it with another row
      // (loan linking reaches this path with transfer fields).
      const endsPlanned = payload.isPlanned ?? prevData.isPlanned;

      if (endsPlanned) {
        if (payload.accountId && payload.accountId !== prevData.accountId) {
          await assertAccountCanHoldPlans({ accountId: payload.accountId, callerUserId: payload.userId });
        }

        await assertPlannedStandalone({
          transaction: prevData,
          update: payload,
          message: t({ key: 'transactions.plannedMustBeStandalone' }),
        });
      }

      // Only an explicit nature change — promoting a non-transfer to a transfer, or
      // explicitly discarding a transfer link — has its own broken cross-user
      // opposite-tx handling and stays blocked for recipients.
      assertSharedWritePhase1Guards({
        isOwner: authCtx.isOwner,
        involvesTransfer: isCreatingTransfer(payload, prevData) || isDiscardingTransfer(payload, prevData),
        involvesRefund: payload.refundedByTxIds !== undefined || payload.refundsTargets !== undefined,
        changesAccountId: payload.accountId !== undefined && payload.accountId !== prevData.accountId,
      });
      await assertLinkedAssetAllowed({
        userId: payload.userId,
        isAccountOwner: authCtx.isOwner,
        linkedAssetId: payload.linkedAssetId,
        prevLinkedAssetId: prevData.linkedAssetId,
        excludeFromAssetTotals: payload.excludeFromAssetTotals,
        prevExcludeFromAssetTotals: prevData.excludeFromAssetTotals,
        transferNature: payload.transferNature ?? prevData.transferNature,
      });

      // Recipients editing a shared-account tx whose currency they haven't connected
      // would otherwise trip `currencyNotConnected` inside the ref-amount lookup.
      // Auto-connect so the guard stays internal and not user-facing.
      if (!authCtx.isOwner) {
        const { currency: callerDefaultCurrency } = await UsersCurrencies.getCurrency({
          userId: ctx.callerUserId,
          isDefaultCurrency: true,
        });
        if (prevData.currencyCode !== callerDefaultCurrency.code) {
          await ensureUserCurrencyConnected({
            userId: ctx.callerUserId,
            currencyCode: prevData.currencyCode,
            definitionOwnerUserId: authCtx.accountOwnerUserId,
          });
        }
      }

      const canSetLoanInterest =
        (isUpdatingTransferTx(payload, prevData) && Boolean(prevData.transferId)) ||
        (isCreatingTransfer(payload, prevData) && !payload.destinationTransactionId);
      if (payload.loanInterest != null && !canSetLoanInterest) {
        throw new ValidationError({ message: t({ key: 'transactions.loanInterestNotLoanPayment' }) });
      }

      // Validate that passed parameters are not breaking anything
      await validateTransaction(payload, prevData, ctx);

      if (payload.categoryId !== undefined && payload.categoryId !== null) {
        await findOrThrowNotFound({
          query: Categories.findOne({
            where: { id: payload.categoryId, userId: ctx.accountOwnerUserId },
          }),
          message: 'Category not found or does not belong to user.',
        });
      }

      // Make basic updation to the base transaction. "Transfer" transactions
      // handled down in the code
      const baseTransaction = await makeBasicBaseTxUpdation(payload, prevData, ctx);

      let updatedTransactions: [Transactions.default, Transactions.default?] = [baseTransaction];
      // Set when the row just became a payment on a loan: a new pair, or a pair moved to another account.
      let newPaymentLegs: Awaited<ReturnType<typeof createOppositeTransaction>> | undefined;

      const helperFunctionsArgs: HelperFunctionsArgs = [payload, prevData, baseTransaction];

      if (isUpdatingTransferTx(payload, prevData)) {
        // Handle the case when initially tx was "expense", became "transfer",
        // but now user wants to unmark it from transfer and make "income"
        if (payload.transactionType !== undefined && payload.transactionType !== prevData.transactionType) {
          await unlinkOppositeTransaction(helperFunctionsArgs);
        }

        const { baseTx, oppositeTx, isDestinationAccountChanged } =
          await updateTransferTransaction(helperFunctionsArgs);

        updatedTransactions = [baseTx, oppositeTx];
        if (isDestinationAccountChanged && oppositeTx) newPaymentLegs = { baseTx, oppositeTx };
      } else if (isCreatingTransfer(payload, prevData)) {
        if (payload.destinationTransactionId) {
          const result = await linkTransactions({
            userId: payload.userId,
            ids: [[updatedTransactions[0].id, payload.destinationTransactionId]],
            ignoreBaseTxTypeValidation: true,
          });
          const [baseTx, oppositeTx] = result[0]!;

          updatedTransactions = [baseTx, oppositeTx];
        } else {
          const { baseTx, oppositeTx } = await createOppositeTransaction([
            // When updating existing tx we usually don't pass transactionType, so
            // it will be `undefined`, that's why we derive it from prevData
            {
              ...payload,
              time: payload.time ?? new Date(),
              transactionType: payload.transactionType ?? prevData.transactionType,
            },
            baseTransaction,
          ]);
          updatedTransactions = [baseTx, oppositeTx];
          newPaymentLegs = { baseTx, oppositeTx };
        }
      } else if (isDiscardingTransfer(payload, prevData)) {
        const unlinkedBaseTx = await unlinkOppositeTransaction(helperFunctionsArgs);
        if (unlinkedBaseTx) updatedTransactions = [unlinkedBaseTx];
      }

      // Handle splits
      const isTransfer = isTwoLegTransfer(baseTransaction.transferNature) || isTwoLegTransfer(payload.transferNature);

      if (payload.splits !== undefined) {
        if (isTransfer) {
          // If transaction is or becomes a transfer, delete any existing splits.
          // Auth on the parent transaction has already passed, so split deletion is
          // keyed by transactionId only — recipient writers can clear owner-authored
          // splits when permitted by `transactionsWriteScope`.
          await deleteSplitsForTransaction({ transactionId: baseTransaction.id });
        } else if (payload.splits === null || payload.splits.length === 0) {
          // Explicitly clearing splits
          await deleteSplitsForTransaction({ transactionId: baseTransaction.id });
        } else {
          // Update splits. `userId` here is creator metadata stamped on newly
          // inserted split rows — internal lookups inside `manageSplits` are keyed
          // by `transactionId` only. `accountOwnerUserId` scopes the category-existence
          // check so recipients on shared accounts validate against the owner's set.
          await manageSplits({
            transactionId: baseTransaction.id,
            userId: ctx.callerUserId,
            accountOwnerUserId: ctx.accountOwnerUserId,
            splits: payload.splits,
            transactionAmount: baseTransaction.amount,
            transactionCurrencyCode: baseTransaction.currencyCode,
            transactionTime: baseTransaction.time,
            transferNature: baseTransaction.transferNature,
          });
        }
      } else if (isCreatingTransfer(payload, prevData)) {
        // If transaction is becoming a transfer, clear any existing splits
        await deleteSplitsForTransaction({ transactionId: baseTransaction.id });
      }

      // Handle tags
      if (payload.tagIds !== undefined) {
        if (payload.tagIds === null || payload.tagIds.length === 0) {
          // Clear all tags
          await baseTransaction.$set('tags', []);
        } else {
          // Validate that all tagIds belong to the current user
          const userTags = await Tags.findAll({
            where: { userId: payload.userId, id: payload.tagIds },
            attributes: ['id'],
          });

          if (userTags.length !== payload.tagIds.length) {
            throw new ValidationError({
              message: t({ key: 'transactions.invalidTagIds' }),
            });
          }

          // Set new tags
          await baseTransaction.$set('tags', payload.tagIds);

          if (payload.tagIds?.length) {
            // Emit event for real-time reminders check (handled by event listener)
            eventBus.emit(DOMAIN_EVENTS.TRANSACTIONS_TAGGED, { tagIds: payload.tagIds, userId: payload.userId });
          }
        }
      }

      // After the tag write above, which replaces the row's tag set.
      if (newPaymentLegs) await applyLoanPaymentTags(newPaymentLegs);

      await matchEditedTransactionToSubscriptions({
        transaction: updatedTransactions[0],
        payload,
        prevData,
        accountOwnerUserId: ctx.accountOwnerUserId,
      });

      // Confirming a plan is the moment its money moves, so a subscription it is linked to
      // can settle its period now.
      if (prevData.isPlanned && !baseTransaction.isPlanned) {
        await settlePeriodOnConfirm({ transaction: baseTransaction, userId: ctx.accountOwnerUserId });
      }

      await syncPaymentLegs({
        userId: payload.userId,
        mainTxId: baseTransaction.id,
        legs: payload.paymentLegs,
        mainCurrencyChanged: baseTransaction.currencyCode !== prevData.currencyCode,
      });

      if (touchesRefundState({ payload, prevData, baseTransaction })) {
        await validateRefundLinks({ userId: ctx.txCreatorUserId, txId: payload.id });
      }

      return updatedTransactions;
    } catch (e) {
      logger.error(e as Error);
      throw e;
    }
  },
);
