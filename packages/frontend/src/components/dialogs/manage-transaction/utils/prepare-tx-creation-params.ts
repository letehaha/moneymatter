import { createTransaction } from '@/api';
import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import {
  ACCOUNT_CATEGORIES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type RecordId,
  type SplitInput,
} from '@bt/shared/types';

import {
  getOppositeTxType,
  getTxTypeFromFormType,
  getFormLoanPayment,
  getTransferLoanPayment,
  resolveFormIsPlanned,
  resolveOriginalCurrencyPair,
} from '../helpers';
import { type FormSplit, UI_FORM_STRUCT } from '../types';
import { formLegsToPaymentLegs } from './payment-legs';
import { toRefundsTargets } from './refund-shares';
import { resolveFormLocation } from './resolve-form-location';
import { buildOppositeLeg, getSplittableFields, isFieldSplit } from './transfer-sides';

/**
 * Converts form splits to API split format
 */
const formSplitsToApiSplits = (splits: FormSplit[] | undefined): SplitInput[] | undefined => {
  if (!splits || splits.length === 0) return undefined;

  return splits
    .filter((split) => split.category && split.amount !== null && split.amount > 0)
    .map((split) => ({
      categoryId: split.category!.id,
      amount: split.amount as number,
      note: split.note || undefined,
      tagIds: split.tagIds,
    }));
};

export const prepareTxCreationParams = ({
  form,
  isTransferTx,
  isCurrenciesDifferent,
}: {
  form: UI_FORM_STRUCT;
  isTransferTx: boolean;
  isCurrenciesDifferent: boolean;
}) => {
  const { amount, note, time, type: formTxType, paymentType, account, toAccount, category } = form;

  const accountId = account!.id;
  const loanPayment = isTransferTx ? null : getFormLoanPayment({ form });

  const creationParams: Parameters<typeof createTransaction>[0] = {
    amount: amount!,
    note,
    externalUrl: form.externalUrl?.trim() || undefined,
    externalReference: form.externalReference?.trim() || undefined,
    location: resolveFormLocation(form),
    time: time.toUTCString(),
    transactionType: getTxTypeFromFormType(formTxType),
    paymentType: paymentType!.value,
    accountId,
    // Always send the array, even empty: payee tags are applied client-side
    // here, and sending the set stops the backend re-adding tags the user
    // deselected for a payee they picked. A payee the backend matches itself
    // still merges its defaults on top.
    tagIds: form.tagIds ?? [],
  };

  // Only forward refund links whose counterpart opposes the form's type —
  // the backend rejects a same-type link (422), so a stale post-toggle selection
  // must not be sent. A plan carries no refund link either.
  const expectedRefundType = getOppositeTxType(getTxTypeFromFormType(formTxType));
  const refundLinks = form.refundsTx ?? [];
  const refundsTargets = toRefundsTargets({ links: refundLinks });
  if (
    refundsTargets.length &&
    refundLinks.every((link) => link.transaction.transactionType === expectedRefundType) &&
    !resolveFormIsPlanned({ form }) &&
    !loanPayment
  ) {
    creationParams.refundsTargets = refundsTargets;
  }

  if (form.excludeFromStats) {
    creationParams.excludeFromStats = true;
  }

  // if (linkedTransaction) {
  //   creationParams.destinationTransactionId = linkedTransaction.id;
  //   creationParams.transferNature = TRANSACTION_TRANSFER_NATURE.common_transfer;
  //   // TODO: also take care about the case when user is filling a form for
  //   // "target amount" and "target account" and linking exactly to them
  // } else {
  // // everything that is below...
  if (isTransferTx) {
    creationParams.destinationAccountId = toAccount!.id;
    const transferLoan = getTransferLoanPayment({ form });
    creationParams.destinationAmount = isCurrenciesDifferent
      ? form.targetAmount!
      : (transferLoan?.principal ?? amount!);
    const isLoanDestination = toAccount!.accountCategory === ACCOUNT_CATEGORIES.loan;
    // Destination is loan-category → stamp transfer_to_loan so reports can
    // isolate loan payments without joining through the destination account.
    creationParams.transferNature = isLoanDestination
      ? TRANSACTION_TRANSFER_NATURE.transfer_to_loan
      : TRANSACTION_TRANSFER_NATURE.common_transfer;
    // A loan payment is spending, so it carries a category; a plain transfer has none.
    if (isLoanDestination && category) creationParams.categoryId = category.id;
    if (transferLoan?.countPrincipalAsSpending !== undefined) {
      creationParams.countPrincipalAsSpending = transferLoan.countPrincipalAsSpending;
    }
    if (transferLoan?.interest != null) {
      creationParams.loanInterest = transferLoan.interest;
    }
  } else {
    if (!category) {
      throw new Error('A non-transfer transaction cannot be created without a category');
    }
    creationParams.categoryId = category.id;
  }

  if (loanPayment) {
    creationParams.transferNature = TRANSACTION_TRANSFER_NATURE.transfer_to_loan;
    creationParams.destinationAccountId = loanPayment.account.id;
    if (loanPayment.kind === 'cross-currency') {
      creationParams.destinationAmount = loanPayment.amountApplied!;
    } else {
      creationParams.destinationAmount = loanPayment.principal!;
      if (loanPayment.countPrincipalAsSpending !== undefined) {
        creationParams.countPrincipalAsSpending = loanPayment.countPrincipalAsSpending;
      }
      if (loanPayment.interest != null) creationParams.loanInterest = loanPayment.interest;
    }
  } else if (!isTransferTx) {
    const apiSplits = formSplitsToApiSplits(form.splits);
    if (apiSplits && apiSplits.length > 0) {
      creationParams.splits = apiSplits;
    }

    if (form.linkedAssetId) creationParams.linkedAssetId = form.linkedAssetId;

    if (resolveFormIsPlanned({ form })) {
      creationParams.isPlanned = true;
    }

    const originalPair = resolveOriginalCurrencyPair({ form });
    if (originalPair.state === 'pair') {
      creationParams.originalAmount = originalPair.originalAmount;
      creationParams.originalCurrencyCode = originalPair.originalCurrencyCode;
    }

    const paymentLegs = formLegsToPaymentLegs({
      legs: form.paymentLegs ?? [],
      mainCurrencyCode: form.account?.currencyCode,
    });
    if (paymentLegs.length) creationParams.paymentLegs = paymentLegs;
  }

  const splittableFields = getSplittableFields({ form });
  if (splittableFields.includes('category') && form.transferCategory) {
    creationParams.categoryId = form.transferCategory.id;
  }
  // Manual Payee assignment from the dialog also locks the row server-side
  // so future provider syncs leave it alone.
  if (form.payeeId && (!isTransferTx || splittableFields.includes('payee'))) {
    creationParams.payeeId = form.payeeId as RecordId;
    creationParams.payeeLocked = true;
  }
  const oppositeLeg = buildOppositeLeg({ form, side: 'to' });
  if (oppositeLeg) {
    // Left out, an untouched payment type falls back to the destination account's default.
    if (!form.paymentTypeUserTouched && !isFieldSplit({ form, field: 'paymentType' })) delete oppositeLeg.paymentType;
    creationParams.oppositeLeg = oppositeLeg;
  }

  // Handle transfer_out_wallet
  // Always send amount+accountId and never destination data
  if ([creationParams.accountId, creationParams.destinationAccountId].includes(OUT_OF_WALLET_ACCOUNT_MOCK.id)) {
    creationParams.transferNature = TRANSACTION_TRANSFER_NATURE.transfer_out_wallet;

    if (creationParams.accountId === OUT_OF_WALLET_ACCOUNT_MOCK.id) {
      creationParams.transactionType = TRANSACTION_TYPES.income;
      creationParams.amount = creationParams.destinationAmount!;
      creationParams.accountId = creationParams.destinationAccountId!;
      delete creationParams.destinationAmount;
      delete creationParams.destinationAccountId;
    } else if (creationParams.destinationAccountId === OUT_OF_WALLET_ACCOUNT_MOCK.id) {
      creationParams.transactionType = TRANSACTION_TYPES.expense;
      delete creationParams.destinationAmount;
      delete creationParams.destinationAccountId;
    }
  }

  return creationParams;
};
