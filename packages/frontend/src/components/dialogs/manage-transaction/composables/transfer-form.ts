import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import { isTransferOnlyAccount, useAccountsStore, useCurrenciesStore } from '@/stores';
import { ACCOUNT_CATEGORIES, type AccountModel, TRANSACTION_TYPES, TransactionModel } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { Ref, computed, watch } from 'vue';

import { UI_FORM_STRUCT } from '../types';

export type TransferDestinationType = 'account' | 'portfolio' | 'loan';

/**
 * A transfer-only account may only be the source of a transfer into an account. An edit keeps
 * its source when the destination pill changes, so only a new transaction drops it there.
 */
export const mustClearTransferOnlySource = ({
  account,
  isCreation,
  isTransfer,
  wasTransfer,
  destinationType,
}: {
  account: Pick<AccountModel, 'accountCategory'> | null | undefined;
  isCreation: boolean;
  isTransfer: boolean;
  wasTransfer: boolean;
  destinationType: TransferDestinationType;
}): boolean => {
  if (!account || !isTransferOnlyAccount({ account })) return false;
  if (!isTransfer) return wasTransfer;
  return isCreation && destinationType !== 'account';
};

/** The account field's source list. Loan payments and portfolio transfers never come out of a transfer-only account. */
export const resolveSourceAccounts = <T>({
  isTransfer,
  destinationType,
  nonTransferAccounts,
  transferSourceAccounts,
  txTargetableSourceAccounts,
}: {
  isTransfer: boolean;
  destinationType: TransferDestinationType;
  nonTransferAccounts: T[];
  transferSourceAccounts: T[];
  txTargetableSourceAccounts: T[];
}): T[] => {
  if (!isTransfer) return nonTransferAccounts;
  return destinationType === 'account' ? transferSourceAccounts : txTargetableSourceAccounts;
};

export const useTransferFormLogic = ({
  form,
  isTransferTx,
  isRecordBankLocked,
  isOppositeBankLocked,
  isRecordOnBankAccount,
  isOppositeOnBankAccount,
  transaction,
  oppositeTransaction,
  linkedTransaction,
  transferDestinationType,
}: {
  form: Ref<UI_FORM_STRUCT>;
  isTransferTx: Ref<boolean>;
  /** The leg's amount is bank-owned. */
  isRecordBankLocked: Ref<boolean>;
  isOppositeBankLocked: Ref<boolean>;
  /** The leg sits on a bank-linked account, so it can never move to another one. */
  isRecordOnBankAccount: Ref<boolean>;
  isOppositeOnBankAccount: Ref<boolean>;
  transaction: TransactionModel | undefined;
  oppositeTransaction: TransactionModel | undefined;
  linkedTransaction: Ref<TransactionModel | null>;
  transferDestinationType: Ref<TransferDestinationType>;
}) => {
  const { currenciesMap } = storeToRefs(useCurrenciesStore());
  const { transferDestinationAccountsActiveFirst } = storeToRefs(useAccountsStore());

  const toAccount = computed(() => form.value.toAccount);

  const isTargetFieldVisible = computed(() => {
    if (isTransferTx.value && linkedTransaction.value) return false;
    if (transferDestinationType.value === 'portfolio') return false;
    // A loan payment posts in the loan's currency — cross-currency needs the user
    // to enter the loan-side amount too, or the payload has no destination amount.
    if (transferDestinationType.value === 'loan') {
      const sourceCode = form.value.account?.currencyCode;
      const loanCode = form.value.toAccount?.currencyCode;
      return Boolean(isTransferTx.value && sourceCode && loanCode && sourceCode !== loanCode);
    }
    return isTransferTx.value;
  });

  const isAmountFieldDisabled = computed(() => {
    if (isRecordBankLocked.value) {
      if (!isTransferTx.value) return true;
      if (transaction?.transactionType === TRANSACTION_TYPES.expense) return true;
    }
    if (isOppositeBankLocked.value && oppositeTransaction?.transactionType === TRANSACTION_TYPES.expense) return true;
    // Means it's "Out of wallet"
    if (form.value.account?.id === OUT_OF_WALLET_ACCOUNT_MOCK.id) return true;
    if (isTransferTx.value && linkedTransaction.value) return true;
    return false;
  });

  const isTargetAmountFieldDisabled = computed(() => {
    if (isRecordBankLocked.value) {
      if (!isTransferTx.value) return true;
      if (transaction?.transactionType === TRANSACTION_TYPES.income) return true;
    }
    if (isOppositeBankLocked.value) {
      if (oppositeTransaction?.transactionType === TRANSACTION_TYPES.income) return true;
    }
    // Means it's "Out of wallet"
    if (toAccount.value?.id === OUT_OF_WALLET_ACCOUNT_MOCK.id) return true;
    if (isTransferTx.value && linkedTransaction.value) return true;
    return false;
  });

  const targetCurrency = computed(() =>
    form.value.toAccount?.currencyCode ? currenciesMap.value[form.value.toAccount.currencyCode] : undefined,
  );

  const fromAccountFieldDisabled = computed(() => {
    if (isRecordOnBankAccount.value) {
      if (!isTransferTx.value) return true;
      if (transaction?.transactionType === TRANSACTION_TYPES.expense) return true;
    }
    if (isOppositeOnBankAccount.value && oppositeTransaction?.transactionType === TRANSACTION_TYPES.expense)
      return true;
    if (isTransferTx.value && linkedTransaction.value) return true;
    return false;
  });

  const toAccountFieldDisabled = computed(() => {
    if (isRecordOnBankAccount.value) {
      if (!isTransferTx.value) return true;
      if (transaction?.transactionType === TRANSACTION_TYPES.income) return true;
    }
    if (isOppositeOnBankAccount.value) {
      if (oppositeTransaction?.transactionType === TRANSACTION_TYPES.income) return true;
    }
    if (isTransferTx.value && linkedTransaction.value) return true;
    return false;
  });

  // A loan payment never comes out of a transfer-only account.
  const isOfferedDestination = ({ account }: { account: AccountModel }) =>
    account.id !== form.value.account?.id &&
    !(
      account.accountCategory === ACCOUNT_CATEGORIES.loan &&
      form.value.account &&
      isTransferOnlyAccount({ account: form.value.account })
    );

  const transferDestinationAccounts = computed(() =>
    transferDestinationAccountsActiveFirst.value.filter((account) => isOfferedDestination({ account })),
  );

  watch(
    () => form.value.account,
    () => {
      if (form.value.toAccount && !isOfferedDestination({ account: form.value.toAccount })) {
        // eslint-disable-next-line no-param-reassign
        form.value.toAccount = undefined;
      }
    },
  );

  return {
    isAmountFieldDisabled,
    isTargetFieldVisible,
    isTargetAmountFieldDisabled,
    targetCurrency,
    fromAccountFieldDisabled,
    toAccountFieldDisabled,
    transferDestinationAccounts,
  };
};
