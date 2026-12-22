import { OUT_OF_WALLET_ACCOUNT_MOCK, VERBOSE_PAYMENT_TYPES } from '@/common/const';
import type { FormattedCategory } from '@/common/types';
import { getBankRowPermissions } from '@/common/utils/bank-row-permissions';
import { buildDescendantMap } from '@/components/common/category-exclusions/helpers';
import {
  findFirstFormattedCategory,
  findFormattedCategoryById,
  getArchivedCategoryIds,
  getInitialCategory,
} from '@/stores/categories/helpers';
import {
  isTwoLegTransfer,
  ACCOUNT_CATEGORIES,
  AccountModel,
  CategoryModel,
  CurrencyModel,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  TransactionModel,
} from '@bt/shared/types';

import { FORM_TYPES, type FormLoanPayment, type FormSplit, UI_FORM_STRUCT } from './types';
import { hasPaymentParts, paymentPartsToFormLegs } from './utils/payment-legs';

export const getDestinationAccount = ({
  isRecordPinned,
  sourceTransaction,
  account,
  toAccount,
}: {
  isRecordPinned: boolean;
  sourceTransaction: TransactionModel;
  account: AccountModel;
  toAccount: AccountModel;
}) => {
  if (isRecordPinned) {
    const isIncome = sourceTransaction.transactionType === TRANSACTION_TYPES.income;
    return isIncome ? account : toAccount;
  }
  return toAccount;
};

export const getDestinationAmount = ({
  fromAmount,
  toAmount,
  isCurrenciesDifferent,
  isRecordPinned,
  sourceTransaction,
}: {
  fromAmount: number;
  toAmount: number;
  isCurrenciesDifferent: boolean;
  isRecordPinned: boolean;
  sourceTransaction: TransactionModel;
}) => {
  if (isRecordPinned) {
    const isIncome = sourceTransaction.transactionType === TRANSACTION_TYPES.income;
    return isIncome ? fromAmount : toAmount;
  }
  return isCurrenciesDifferent ? toAmount : fromAmount;
};

export const getFormTypeFromTransaction = (tx: TransactionModel): FORM_TYPES => {
  if (isTwoLegTransfer(tx.transferNature) || tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet) {
    return FORM_TYPES.transfer;
  }

  return tx.transactionType === TRANSACTION_TYPES.expense ? FORM_TYPES.expense : FORM_TYPES.income;
};

export const getTxTypeFromFormType = (formType: FORM_TYPES): TRANSACTION_TYPES => {
  // When user creates a brand-new "transfer" transaction, it's always should be
  // considered as "expense"
  if (formType === FORM_TYPES.transfer) return TRANSACTION_TYPES.expense;

  return formType === FORM_TYPES.expense ? TRANSACTION_TYPES.expense : TRANSACTION_TYPES.income;
};

/**
 * A refund and the transaction it refunds always sit on opposite sides — an
 * expense is refunded by income and vice versa. The backend enforces this pairing,
 * so this mirrors it client-side: given a transaction type, return the type its
 * refund counterpart must have.
 */
export const getOppositeTxType = (type: TRANSACTION_TYPES): TRANSACTION_TYPES =>
  type === TRANSACTION_TYPES.expense ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense;

export const isOutOfWalletAccount = (account: typeof OUT_OF_WALLET_ACCOUNT_MOCK) => account._isOutOfWallet;

// A planned row is user-entered data the bank hasn't confirmed yet, so amount and date
// stay editable even on a provider-linked account.
export const isTxEditableAsManual = ({
  transaction,
  isRecordBankLocked,
}: {
  transaction: TransactionModel | undefined | null;
  isRecordBankLocked: boolean;
}): boolean => !isRecordBankLocked || !!transaction?.isPlanned;

// Transfers can't be planned, so a flag left over from a type switch must never reach
// the payload.
export const resolveFormIsPlanned = ({ form }: { form: UI_FORM_STRUCT }): boolean =>
  form.type !== FORM_TYPES.transfer && !!form.isPlanned;

type OriginalCurrencyPairResolution =
  | { state: 'untouched' }
  | { state: 'clear' }
  | { state: 'pair'; originalAmount: number; originalCurrencyCode: string };

/**
 * What the form says the original-amount pair should become. A half-filled form resolves to
 * `untouched`, never `clear`: a currency the store has not resolved yet must not wipe the
 * stored amount.
 */
export const resolveOriginalCurrencyPair = ({ form }: { form: UI_FORM_STRUCT }): OriginalCurrencyPairResolution => {
  const originalAmount = form.originalAmount ?? null;
  const originalCurrencyCode = form.originalCurrency?.code ?? null;

  if (originalAmount !== null && originalCurrencyCode !== null) {
    return { state: 'pair', originalAmount, originalCurrencyCode };
  }
  if (originalAmount === null && originalCurrencyCode === null) return { state: 'clear' };
  return { state: 'untouched' };
};

/**
 * Payment rows can't go to Trash until unlinked. Portfolio and venture rows are left to the
 * backend, which decides by the link row rather than `transferNature`.
 */
export const isPaymentTransaction = ({ transaction }: { transaction: TransactionModel }): boolean =>
  !!transaction.paymentParentId || hasPaymentParts({ transaction });

// The backend cascades a transfer delete across both legs, so a partner the bank owns
// (which can't be removed) would orphan the call — hide the button instead.
export const canDeleteTransaction = ({
  transaction,
  oppositeTransaction,
  accounts,
  canMutate,
}: {
  transaction: TransactionModel | undefined | null;
  oppositeTransaction: TransactionModel | undefined | null;
  accounts: Record<string, AccountModel>;
  canMutate: boolean;
}): boolean => {
  if (!transaction || !canMutate || isPaymentTransaction({ transaction })) return false;
  // A planned row is never a transfer leg, so the backend deletes it whatever account it sits on.
  if (transaction.isPlanned) return true;
  return [transaction, oppositeTransaction].every((leg) => {
    if (!leg) return true;
    const account = accounts[leg.accountId];
    return !!account && getBankRowPermissions({ transaction: leg, account }).canDelete;
  });
};

export const isLoanLinkRemoved = ({ form }: { form: UI_FORM_STRUCT }): boolean => form.loan?.kind === 'removed';

export const getFormLoanPayment = ({ form }: { form: UI_FORM_STRUCT }): FormLoanPayment | null =>
  form.type === FORM_TYPES.expense && form.loan && form.loan.kind !== 'removed' ? form.loan : null;

export const getTransferLoanPayment = ({
  form,
}: {
  form: UI_FORM_STRUCT;
}): Extract<FormLoanPayment, { kind: 'same-currency' }> | null =>
  form.type === FORM_TYPES.transfer &&
  form.loan?.kind === 'same-currency' &&
  form.loan.account.id === form.toAccount?.id
    ? form.loan
    : null;

export const isLoanCrossCurrency = ({
  account,
  loanAccount,
}: {
  account: AccountModel | null | undefined;
  loanAccount: AccountModel;
}): boolean => !!account && account.currencyCode !== loanAccount.currencyCode;

/** Rebuilds the payment as the other kind, values pending, when the source currency crossed the loan's. */
export const realignLoanPayment = ({
  loan,
  account,
}: {
  loan: FormLoanPayment;
  account: AccountModel | null | undefined;
}): FormLoanPayment => {
  if (!account) return loan;
  const isCross = isLoanCrossCurrency({ account, loanAccount: loan.account });
  if (isCross === (loan.kind === 'cross-currency')) return loan;
  return isCross
    ? { kind: 'cross-currency', account: loan.account, amountApplied: null }
    : { kind: 'same-currency', account: loan.account, principal: null, interest: null };
};

export const isLoanLinkRemoval = ({
  form,
  transaction,
}: {
  form: UI_FORM_STRUCT;
  transaction: TransactionModel | undefined | null;
}): boolean =>
  isLoanLinkRemoved({ form }) && transaction?.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan;

/** Both legs of a loan payment whose loan leg sits on a loan account the caller has, in either order. */
export const getLoanPaymentLegs = ({
  transaction,
  oppositeTransaction,
  accounts,
}: {
  transaction: TransactionModel | undefined | null;
  oppositeTransaction: TransactionModel | undefined | null;
  accounts: Record<string, AccountModel>;
}): { cashLeg: TransactionModel; loanLeg: TransactionModel; loanAccount: AccountModel } | null => {
  if (transaction?.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_to_loan || !oppositeTransaction) return null;
  const isCashLeg = transaction.transactionType === TRANSACTION_TYPES.expense;
  const cashLeg = isCashLeg ? transaction : oppositeTransaction;
  const loanLeg = isCashLeg ? oppositeTransaction : transaction;
  const loanAccount = accounts[loanLeg.accountId];
  if (loanAccount?.accountCategory !== ACCOUNT_CATEGORIES.loan) return null;
  return { cashLeg, loanLeg, loanAccount };
};

/**
 * Builds a flat map of category id -> FormattedCategory from the nested structure
 */
export const buildFormattedCategoriesMap = (
  categories: FormattedCategory[],
  map: Record<string, FormattedCategory> = {},
): Record<string, FormattedCategory> => {
  for (const category of categories) {
    map[category.id] = category;
    if (category.subCategories?.length > 0) {
      buildFormattedCategoriesMap(category.subCategories, map);
    }
  }
  return map;
};

export const prepopulateForm = (params: {
  transaction: TransactionModel | undefined;
  oppositeTransaction: TransactionModel | undefined;
  categories: Record<string, CategoryModel>;
  accounts: Record<string, AccountModel>;
  formattedCategories: FormattedCategory[];
  /** Resolves `originalCurrencyCode` to the picker's option. Loads async, so it can be empty. */
  systemCurrencies: CurrencyModel[];
  /** Candidate categories, first found wins, for a loan payment saved without one: the loan's default, then the user's. */
  getLoanDefaultCategoryIds?: (params: { loanAccountId: string }) => (string | null | undefined)[];
}): UI_FORM_STRUCT | undefined => {
  const {
    transaction,
    oppositeTransaction,
    categories,
    accounts,
    formattedCategories,
    systemCurrencies,
    getLoanDefaultCategoryIds,
  } = params;
  // A loan payment is an expense filled from its cash leg, whichever leg the form was opened on.
  const loanPayment = getLoanPaymentLegs({ transaction, oppositeTransaction, accounts });
  if (loanPayment && transaction !== loanPayment.cashLeg) {
    return prepopulateForm({ ...params, transaction: loanPayment.cashLeg, oppositeTransaction: loanPayment.loanLeg });
  }

  if (transaction) {
    // Build a flat map from formattedCategories for split conversion
    const formattedCategoriesMap = buildFormattedCategoriesMap(formattedCategories);

    // Plain transfers have no category; toggling one to expense/income starts from the first category.
    const resolvedCategory =
      formattedCategoriesMap[transaction.categoryId] ??
      categories[transaction.categoryId] ??
      getInitialCategory({ categories: formattedCategories });

    const initialFormValues = {
      type: getFormTypeFromTransaction(transaction),
      category: resolvedCategory,
      time: new Date(transaction.time),
      paymentType: VERBOSE_PAYMENT_TYPES.find((item) => item.value === transaction.paymentType),
      note: transaction.note ?? undefined,
      externalUrl: transaction.externalUrl ?? undefined,
      externalReference: transaction.externalReference ?? undefined,
      latitude: transaction.location?.latitude,
      longitude: transaction.location?.longitude,
      refundedByTxs: undefined,
      refundsTx: undefined,
      // Extract tag IDs from transaction tags if present
      tagIds: transaction.tags?.map((tag) => tag.id as string) ?? [],
      payeeId: transaction.payeeId ?? null,
      // Existing tx has a categoryId already, so treat the picker as user-touched
      // to prevent later Payee selections from silently overwriting it.
      categoryUserTouched: transaction.categoryId !== null && transaction.categoryId !== undefined,
      isPlanned: Boolean(transaction.isPlanned),
      excludeFromStats: Boolean(transaction.excludeFromStats),
      linkedAssetId: transaction.linkedAssetId ?? null,
      originalAmount: transaction.originalAmount ?? null,
      originalCurrency: transaction.originalCurrencyCode
        ? (systemCurrencies.find((item) => item.code === transaction.originalCurrencyCode) ?? null)
        : null,
    } as UI_FORM_STRUCT;

    // Convert transaction splits to form splits
    if (transaction.splits && transaction.splits.length > 0) {
      initialFormValues.splits = transaction.splits.map(
        (split): FormSplit => ({
          id: split.id,
          category: formattedCategoriesMap[split.categoryId] ?? null,
          amount: split.amount,
          note: split.note,
          tagIds: split.tags?.map((tag) => tag.id),
        }),
      );
    }

    if (hasPaymentParts({ transaction })) {
      initialFormValues.paymentLegs = paymentPartsToFormLegs({
        parts: transaction.paymentParts!,
        mainTransactionId: transaction.id,
        accounts,
      });
    }

    if (loanPayment) {
      const { loanLeg, loanAccount } = loanPayment;
      initialFormValues.type = FORM_TYPES.expense;
      if (transaction.categoryId == null) {
        initialFormValues.category = findFirstFormattedCategory({
          categories: formattedCategories,
          ids: getLoanDefaultCategoryIds?.({ loanAccountId: loanAccount.id }) ?? [],
        });
      }
      initialFormValues.amount = transaction.amount;
      initialFormValues.account = accounts[transaction.accountId]!;
      initialFormValues.loan =
        transaction.currencyCode === loanLeg.currencyCode
          ? {
              kind: 'same-currency',
              account: loanAccount,
              principal: loanLeg.amount,
              interest: loanLeg.interestAmount ?? null,
              countPrincipalAsSpending: transaction.countPrincipalAsSpending,
            }
          : { kind: 'cross-currency', account: loanAccount, amountApplied: loanLeg.amount };
    } else if (transaction.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet) {
      if (transaction.transactionType === TRANSACTION_TYPES.income) {
        initialFormValues.account = OUT_OF_WALLET_ACCOUNT_MOCK;
        initialFormValues.targetAmount = transaction.amount;
        initialFormValues.toAccount = accounts[transaction.accountId]!;
      } else if (transaction.transactionType === TRANSACTION_TYPES.expense) {
        initialFormValues.amount = transaction.amount;
        initialFormValues.account = accounts[transaction.accountId]!;
        initialFormValues.toAccount = OUT_OF_WALLET_ACCOUNT_MOCK;
      }
    } else {
      // The form maps "amount/account" to the source (expense) side and
      // "targetAmount/toAccount" to the destination (income) side. When the primary
      // `transaction` is the income side (typical for external income transfers),
      // the source is the opposite transaction — flip the assignment accordingly so
      // the form-data layout doesn't depend on which side the caller treats as primary.
      const isTxIncome = transaction.transactionType === TRANSACTION_TYPES.income;
      const sourceTx = isTxIncome && oppositeTransaction ? oppositeTransaction : transaction;

      initialFormValues.amount = sourceTx.amount;
      initialFormValues.account = accounts[sourceTx.accountId]!;

      if (oppositeTransaction) {
        const destinationTx = isTxIncome ? transaction : oppositeTransaction;
        initialFormValues.toAccount = accounts[destinationTx.accountId]!;
        initialFormValues.targetAmount = destinationTx.amount;
      }
    }
    return initialFormValues;
  }
  return undefined;
};

/** The payee's own default applies even when archived; the most-used category is a guess, so an archived one is skipped. */
export const getPayeeCategory = ({
  categories,
  defaultCategoryId,
  topCategoryId,
}: {
  categories: FormattedCategory[];
  defaultCategoryId: string | null;
  topCategoryId: string | null;
}): FormattedCategory | null => {
  if (defaultCategoryId) return findFormattedCategoryById(categories, defaultCategoryId);
  if (!topCategoryId || getArchivedCategoryIds({ categories }).has(topCategoryId)) return null;
  return findFormattedCategoryById(categories, topCategoryId);
};

/**
 * Categories the picker leaves out of its default list: non-income ones for income, income ones
 * otherwise. Returns undefined when that would leave the list empty or untouched.
 */
export const getUnlistedCategoryIds = ({
  categories,
  incomeCategoryIds,
  isIncome,
}: {
  categories: FormattedCategory[];
  incomeCategoryIds: string[] | undefined;
  isIncome: boolean;
}): Set<string> | undefined => {
  if (!incomeCategoryIds?.length) return undefined;

  const descendants = buildDescendantMap({ categories });
  const allIds = Object.keys(descendants);
  const income = new Set(incomeCategoryIds.flatMap((id) => [id, ...(descendants[id] ?? [])]));
  const unlisted = new Set(allIds.filter((id) => income.has(id) !== isIncome));

  return unlisted.size === 0 || unlisted.size === allIds.length ? undefined : unlisted;
};
