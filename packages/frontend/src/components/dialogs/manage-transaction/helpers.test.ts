import { OUT_OF_WALLET_ACCOUNT_MOCK, VERBOSE_PAYMENT_TYPES } from '@/common/const';
import type { FormattedCategory } from '@/common/types';
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  AccountModel,
  PAYMENT_TYPES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  TransactionModel,
  type RecordId,
} from '@bt/shared/types';
import {
  ACCOUNTS,
  SYSTEM_CURRENCIES,
  USER_CATEGORIES,
  buildOutOfWalletTransaction,
  buildSystemExpenseTransaction,
  buildSystemIncomeTransaction,
  buildSystemTransferExpenseTransaction,
  buildSystemTransferOppositeTransaction,
  getUah2Account,
  getUahAccount,
  getUsdAccount,
} from '@tests/mocks';

import {
  canDeleteTransaction,
  getDestinationAmount,
  getFormLoanPayment,
  getFormTypeFromTransaction,
  getPayeeCategory,
  getTransferLoanPayment,
  getTxTypeFromFormType,
  getUnlistedCategoryIds,
  isLoanLinkRemoved,
  isTxEditableAsManual,
  prepopulateForm,
  realignLoanPayment,
  resolveFormIsPlanned,
  resolveOriginalCurrencyPair,
} from './helpers';
import { FORM_TYPES, type FormLoanPayment, type UI_FORM_STRUCT } from './types';

describe('components/modals/modify-record/helpers', () => {
  describe('getDestinationAmount', () => {
    test.each([
      [[10, 20, false, false, buildSystemIncomeTransaction()], 10],
      [[10, 20, false, true, buildSystemIncomeTransaction()], 10],
      [[10, 20, true, false, buildSystemIncomeTransaction()], 20],

      [[10, 20, false, false, buildSystemExpenseTransaction()], 10],
      [[10, 20, false, true, buildSystemExpenseTransaction()], 20],
      [[10, 20, true, false, buildSystemExpenseTransaction()], 20],
    ])('%s to be %s', (args, expected) => {
      expect(
        getDestinationAmount({
          fromAmount: args[0] as number,
          toAmount: args[1] as number,
          isCurrenciesDifferent: args[2] as boolean,
          isRecordPinned: args[3] as boolean,
          sourceTransaction: args[4] as TransactionModel,
        }),
      ).toBe(expected);
    });
  });

  describe('getFormTypeFromTransaction', () => {
    test.each([
      [buildSystemIncomeTransaction(), FORM_TYPES.income],
      [buildSystemExpenseTransaction(), FORM_TYPES.expense],
      [buildSystemTransferExpenseTransaction(), FORM_TYPES.transfer],
      [buildOutOfWalletTransaction(), FORM_TYPES.transfer],
    ])('%s to be %s', (value, expected) => {
      expect(getFormTypeFromTransaction(value)).toBe(expected);
    });
  });

  describe('getTxTypeFromFormType', () => {
    test.each([
      [FORM_TYPES.income, TRANSACTION_TYPES.income],
      [FORM_TYPES.expense, TRANSACTION_TYPES.expense],
      [FORM_TYPES.transfer, TRANSACTION_TYPES.expense],
    ])('%s to be %s', (value, expected) => {
      expect(getTxTypeFromFormType(value)).toBe(expected);
    });
  });

  describe('prepopulateForm', () => {
    const accountsRecord = ACCOUNTS.reduce(
      (acc, account) => {
        acc[account.id] = account;
        return acc;
      },
      {} as Record<string, (typeof ACCOUNTS)[0]>,
    );

    const categoriesRecord = USER_CATEGORIES.reduce(
      (acc, category) => {
        acc[category.id] = category;
        return acc;
      },
      {} as Record<string, (typeof USER_CATEGORIES)[0]>,
    );

    it('returns undefined when transaction is undefined', () => {
      const result = prepopulateForm({
        transaction: undefined,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toBeUndefined();
    });

    it('keeps a split tag list the transaction did not carry unknown', () => {
      const transaction = buildSystemExpenseTransaction({
        splits: [
          { id: 's1', categoryId: USER_CATEGORIES[1]!.id, amount: 10, note: null, tags: [{ id: 't1', name: 'trip' }] },
          { id: 's2', categoryId: USER_CATEGORIES[2]!.id, amount: 5, note: null, tags: undefined },
        ] as unknown as TransactionModel['splits'],
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.splits!.map((split) => split.tagIds)).toEqual([['t1'], undefined]);
    });

    it('populates form for basic income transaction', () => {
      const transaction = buildSystemIncomeTransaction();

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toMatchObject({
        type: FORM_TYPES.income,
        amount: transaction.amount,
        account: accountsRecord[transaction.accountId],
        category: categoriesRecord[transaction.categoryId],
        note: transaction.note,
        refundedByTxs: undefined,
        refundsTx: undefined,
      });
      expect(result!.time).toBeInstanceOf(Date);
      expect(result!.paymentType!.value).toBe(transaction.paymentType);
    });

    it('populates form for basic expense transaction', () => {
      const transaction = buildSystemExpenseTransaction();

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toMatchObject({
        type: FORM_TYPES.expense,
        amount: transaction.amount,
        account: accountsRecord[transaction.accountId],
        category: categoriesRecord[transaction.categoryId],
      });
    });

    it('populates form for transfer transaction with opposite transaction', () => {
      const sourceAccount = getUahAccount();
      const destinationAccount = getUah2Account();

      const transaction = buildSystemTransferExpenseTransaction({
        accountId: sourceAccount.id,
        amount: 1000,
      });
      const oppositeTransaction = buildSystemTransferOppositeTransaction({
        accountId: destinationAccount.id,
        amount: 1500,
        transferId: transaction.transferId,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toMatchObject({
        type: FORM_TYPES.transfer,
        amount: transaction.amount,
        account: sourceAccount,
        toAccount: destinationAccount,
        targetAmount: oppositeTransaction.amount,
      });
    });

    it('flips source/destination when transaction is the income side of a transfer', () => {
      // Mirrors the external income → transfer flow where the user-facing primary
      // tx is the income side; the form-data layout still expects amount/account
      // to be the source (expense) side.
      const incomeAccount = getUahAccount();
      const expenseAccount = getUah2Account();

      const transaction = buildSystemTransferOppositeTransaction({
        accountId: incomeAccount.id,
        amount: 800,
      });
      const oppositeTransaction = buildSystemTransferExpenseTransaction({
        accountId: expenseAccount.id,
        amount: 800,
        transferId: transaction.transferId,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toMatchObject({
        type: FORM_TYPES.transfer,
        amount: oppositeTransaction.amount,
        account: expenseAccount,
        toAccount: incomeAccount,
        targetAmount: transaction.amount,
      });
    });

    it('falls back to the first active category when transaction.categoryId is null', () => {
      // Transfers are created with `categoryId: null` (see `prepare-tx-creation-params.ts`),
      // so prepopulating a transfer-mode edit without a fallback would leave form.category
      // null and crash `prepareTxUpdationParams` on the way back out. Verify the picker
      // starts with a sensible default — same behavior any freshly-created expense gets.
      const sourceAccount = getUahAccount();
      const transaction = buildSystemTransferExpenseTransaction({
        accountId: sourceAccount.id,
        categoryId: null as unknown as RecordId,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: [{ ...USER_CATEGORIES[0]!, isArchived: true }, ...USER_CATEGORIES.slice(1)],
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result?.category).toEqual(USER_CATEGORIES[1]);
    });

    it('falls back to the income tx itself as source when no opposite is provided', () => {
      // Edge case: an income transfer rendered before the opposite side is loaded.
      // The flip in prepopulateForm should not blow up — it should treat the
      // single tx as the source so the form still has *something* to render.
      const incomeAccount = getUahAccount();

      const transaction = buildSystemTransferOppositeTransaction({
        accountId: incomeAccount.id,
        amount: 500,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toMatchObject({
        type: FORM_TYPES.transfer,
        amount: transaction.amount,
        account: incomeAccount,
      });
      expect(result!.toAccount).toBeUndefined();
      expect(result!.targetAmount).toBeUndefined();
    });

    it('populates form for out-of-wallet income transaction (external → account)', () => {
      const destinationAccount = getUahAccount();

      const transaction = buildSystemIncomeTransaction({
        accountId: destinationAccount.id,
        amount: 500,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
        transactionType: TRANSACTION_TYPES.income,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toMatchObject({
        type: FORM_TYPES.transfer,
        account: OUT_OF_WALLET_ACCOUNT_MOCK,
        toAccount: destinationAccount,
        targetAmount: transaction.amount,
      });
      // amount should not be set for income out-of-wallet
      expect(result!.amount).toBeUndefined();
    });

    it('populates form for out-of-wallet expense transaction (account → external)', () => {
      const sourceAccount = getUahAccount();

      const transaction = buildSystemExpenseTransaction({
        accountId: sourceAccount.id,
        amount: 750,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
        transactionType: TRANSACTION_TYPES.expense,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result).toMatchObject({
        type: FORM_TYPES.transfer,
        account: sourceAccount,
        toAccount: OUT_OF_WALLET_ACCOUNT_MOCK,
        amount: transaction.amount,
      });
      // targetAmount should not be set for expense out-of-wallet
      expect(result!.targetAmount).toBeUndefined();
    });

    it('preserves transaction note', () => {
      const transaction = buildSystemExpenseTransaction({
        note: 'Test note for transaction',
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.note).toBe('Test note for transaction');
    });

    it('maps payment type correctly', () => {
      const transaction = buildSystemExpenseTransaction({
        paymentType: PAYMENT_TYPES.cash,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.paymentType).toEqual(VERBOSE_PAYMENT_TYPES.find((p) => p.value === PAYMENT_TYPES.cash));
    });

    it('converts transaction time to Date object', () => {
      const txTime = new Date('2024-06-15T10:30:00Z');
      const transaction = buildSystemExpenseTransaction({
        time: txTime,
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.time).toBeInstanceOf(Date);
      expect(result!.time.getTime()).toBe(txTime.getTime());
    });

    it('hydrates the original-currency pair from the transaction', () => {
      const transaction = buildSystemExpenseTransaction({
        originalAmount: 1500,
        originalCurrencyCode: 'JPY',
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.originalAmount).toBe(1500);
      expect(result!.originalCurrency).toEqual(SYSTEM_CURRENCIES.find((item) => item.code === 'JPY'));
    });

    it('keeps the original amount when the currency code is unknown to the store', () => {
      const transaction = buildSystemExpenseTransaction({
        originalAmount: 1500,
        originalCurrencyCode: 'ZZZ',
      });

      const result = prepopulateForm({
        transaction,
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.originalAmount).toBe(1500);
      expect(result!.originalCurrency).toBeNull();
    });

    it('hydrates excludeFromStats from the transaction', () => {
      const result = prepopulateForm({
        transaction: buildSystemExpenseTransaction({ excludeFromStats: true }),
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.excludeFromStats).toBe(true);
    });

    it('hydrates linkedAssetId from the transaction', () => {
      const result = prepopulateForm({
        transaction: buildSystemExpenseTransaction({ linkedAssetId: 'flat' as RecordId }),
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.linkedAssetId).toBe('flat');
    });

    it('defaults excludeFromStats to false', () => {
      const result = prepopulateForm({
        transaction: buildSystemExpenseTransaction(),
        oppositeTransaction: undefined,
        accounts: accountsRecord,
        categories: categoriesRecord,
        formattedCategories: USER_CATEGORIES,
        systemCurrencies: SYSTEM_CURRENCIES,
      });

      expect(result!.excludeFromStats).toBe(false);
    });

    describe('loan payment pair', () => {
      const cashAccount = getUahAccount() as AccountModel;
      const uahLoan = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan }) as AccountModel;
      const usdLoan = getUsdAccount({ accountCategory: ACCOUNT_CATEGORIES.loan }) as AccountModel;
      const accounts = { ...accountsRecord, [uahLoan.id]: uahLoan, [usdLoan.id]: usdLoan };
      const category = USER_CATEGORIES[1]!;

      const buildPair = ({ loan, loanAmount }: { loan: AccountModel; loanAmount: number }) => {
        const cashLeg = buildSystemTransferExpenseTransaction({
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
          accountId: cashAccount.id,
          amount: 1000,
          categoryId: category.id,
          note: 'Mortgage',
          payeeId: 'payee-1' as RecordId,
          tags: [{ id: 'tag-1' }] as TransactionModel['tags'],
          countPrincipalAsSpending: false,
        });
        const loanLeg = buildSystemTransferOppositeTransaction({
          transferId: cashLeg.transferId,
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
          accountId: loan.id,
          currencyCode: loan.currencyCode,
          amount: loanAmount,
          interestAmount: loan.currencyCode === cashAccount.currencyCode ? 150 : null,
        });
        return { cashLeg, loanLeg };
      };

      const prepopulate = ({ transaction, opposite }: { transaction: TransactionModel; opposite: TransactionModel }) =>
        prepopulateForm({
          transaction,
          oppositeTransaction: opposite,
          accounts,
          categories: categoriesRecord,
          formattedCategories: USER_CATEGORIES,
          systemCurrencies: SYSTEM_CURRENCIES,
        });

      it('fills an expense from the cash leg with the loan fields of a same-currency payment', () => {
        const { cashLeg, loanLeg } = buildPair({ loan: uahLoan, loanAmount: 800 });

        const result = prepopulate({ transaction: cashLeg, opposite: loanLeg });

        expect(result).toMatchObject({
          type: FORM_TYPES.expense,
          amount: 1000,
          account: cashAccount,
          category,
          note: 'Mortgage',
          payeeId: 'payee-1',
          tagIds: ['tag-1'],
        });
        expect(result!.loan).toEqual({
          kind: 'same-currency',
          account: uahLoan,
          principal: 800,
          interest: 150,
          countPrincipalAsSpending: false,
        });
        expect(result!.toAccount).toBeUndefined();
        expect(result!.targetAmount).toBeUndefined();
      });

      it('fills a payment saved without a category with the loan default, else the user default, or leaves it empty', () => {
        const { cashLeg, loanLeg } = buildPair({ loan: uahLoan, loanAmount: 800 });
        cashLeg.categoryId = null as unknown as RecordId;
        const loanDefault = USER_CATEGORIES[2]!;
        const userDefault = USER_CATEGORIES[1]!;
        const prepopulateWithDefaults = ({ ids }: { ids: (string | null)[] }) =>
          prepopulateForm({
            transaction: cashLeg,
            oppositeTransaction: loanLeg,
            accounts,
            categories: categoriesRecord,
            formattedCategories: USER_CATEGORIES,
            systemCurrencies: SYSTEM_CURRENCIES,
            getLoanDefaultCategoryIds: ({ loanAccountId }) => (loanAccountId === uahLoan.id ? ids : []),
          });

        expect(prepopulateWithDefaults({ ids: [loanDefault.id, userDefault.id] })!.category).toEqual(loanDefault);
        expect(prepopulateWithDefaults({ ids: ['unknown', userDefault.id] })!.category).toEqual(userDefault);
        expect(prepopulateWithDefaults({ ids: [null, 'unknown'] })!.category).toBeNull();

        const withoutDefault = prepopulate({ transaction: cashLeg, opposite: loanLeg });
        expect(withoutDefault!.category).toBeNull();
        expect(withoutDefault!.categoryUserTouched).toBe(false);
      });

      it('fills the same form when opened on the loan leg', () => {
        const { cashLeg, loanLeg } = buildPair({ loan: uahLoan, loanAmount: 800 });

        expect(prepopulate({ transaction: loanLeg, opposite: cashLeg })).toEqual(
          prepopulate({ transaction: cashLeg, opposite: loanLeg }),
        );
      });

      it('puts the loan-side amount into amountApplied of a cross-currency payment', () => {
        const { cashLeg, loanLeg } = buildPair({ loan: usdLoan, loanAmount: 25 });

        const result = prepopulate({ transaction: cashLeg, opposite: loanLeg });

        expect(result!.type).toBe(FORM_TYPES.expense);
        expect(result!.loan).toEqual({ kind: 'cross-currency', account: usdLoan, amountApplied: 25 });
      });

      it('keeps the Transfer tab for a pair whose loan leg is not on a loan account', () => {
        const { cashLeg, loanLeg } = buildPair({ loan: getUah2Account() as AccountModel, loanAmount: 1000 });

        const result = prepopulateForm({
          transaction: cashLeg,
          oppositeTransaction: loanLeg,
          accounts: accountsRecord,
          categories: categoriesRecord,
          formattedCategories: USER_CATEGORIES,
          systemCurrencies: SYSTEM_CURRENCIES,
        });

        expect(result).toMatchObject({ type: FORM_TYPES.transfer, amount: 1000, targetAmount: 1000 });
        expect(result!.loan).toBeUndefined();
      });
    });
  });

  describe('canDeleteTransaction', () => {
    const sourceAccount = getUahAccount();
    const destSystemAccount = getUah2Account();
    const destMonobankAccount = {
      ...getUah2Account(),
      id: '00000000-0000-0000-0000-000000000099' as RecordId,
      type: ACCOUNT_TYPES.monobank,
    } as AccountModel;

    const accounts: Record<string, AccountModel> = {
      [sourceAccount.id!]: sourceAccount as AccountModel,
      [destSystemAccount.id!]: destSystemAccount as AccountModel,
      [destMonobankAccount.id]: destMonobankAccount,
    };

    it('returns false when there is no transaction (create mode)', () => {
      expect(
        canDeleteTransaction({ transaction: undefined, oppositeTransaction: undefined, accounts, canMutate: true }),
      ).toBe(false);
    });

    it('returns false when caller cannot mutate the tx', () => {
      const transaction = buildSystemExpenseTransaction({ accountId: sourceAccount.id! });
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: false })).toBe(
        false,
      );
    });

    it('returns true for a plain system expense the caller can mutate', () => {
      const transaction = buildSystemExpenseTransaction({ accountId: sourceAccount.id! });
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: true })).toBe(
        true,
      );
    });

    it('returns true for a system-to-system transfer pair', () => {
      const transaction = buildSystemTransferExpenseTransaction({ accountId: sourceAccount.id! });
      const oppositeTransaction = buildSystemTransferOppositeTransaction({
        accountId: destSystemAccount.id!,
        transferId: transaction.transferId,
      });
      expect(canDeleteTransaction({ transaction, oppositeTransaction, accounts, canMutate: true })).toBe(true);
    });

    it('returns false when the opposite leg lives on an external (monobank) account', () => {
      // Regression: deleting only the system leg would orphan the external income row,
      // since the backend cascades the pair but cannot remove the monobank-side tx.
      const transaction = buildSystemTransferExpenseTransaction({ accountId: sourceAccount.id! });
      const oppositeTransaction = buildSystemTransferOppositeTransaction({
        accountId: destMonobankAccount.id,
        accountType: ACCOUNT_TYPES.monobank,
        transferId: transaction.transferId,
      });
      expect(canDeleteTransaction({ transaction, oppositeTransaction, accounts, canMutate: true })).toBe(false);
    });

    it('returns false when the primary tx is a bank row (existing behavior preserved)', () => {
      const transaction = buildSystemExpenseTransaction({
        accountId: destMonobankAccount.id,
        accountType: ACCOUNT_TYPES.monobank,
      });
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: true })).toBe(
        false,
      );
    });

    it.each([
      ['before', '2999-01-01T00:00:00.000Z', true],
      ['on or after', '2000-01-01T00:00:00.000Z', true],
      ['without', null, true],
    ] as const)('for a manual row dated %s the seam of a bank account', (_label, bankSeamAt, expected) => {
      const seamAccount = { ...destMonobankAccount, bankSeamAt };
      const transaction = buildSystemExpenseTransaction({ accountId: seamAccount.id });
      expect(
        canDeleteTransaction({
          transaction,
          oppositeTransaction: undefined,
          accounts: { ...accounts, [seamAccount.id]: seamAccount },
          canMutate: true,
        }),
      ).toBe(expected);
    });

    describe('when the opposite transfer leg sits on a seam account', () => {
      const SEAM = '2026-11-01T00:00:00.000Z';
      const seamAccount = { ...destMonobankAccount, bankSeamAt: SEAM };
      const seamAccounts = { ...accounts, [seamAccount.id]: seamAccount };
      const transaction = buildSystemTransferExpenseTransaction({ accountId: sourceAccount.id! });
      const buildOpposite = (overrides: Partial<TransactionModel>) =>
        buildSystemTransferOppositeTransaction({
          accountId: seamAccount.id,
          transferId: transaction.transferId,
          ...overrides,
        });

      it.each([
        ['a pre-seam manual row', { time: new Date('2026-10-31T23:59:59.999Z') }, true],
        ['a manual row on the seam day', { time: new Date(SEAM) }, true],
        ['a bank-delivered row', { time: new Date(SEAM), accountType: ACCOUNT_TYPES.monobank }, false],
      ] as const)('with %s as the opposite leg', (_label, overrides, expected) => {
        expect(
          canDeleteTransaction({
            transaction,
            oppositeTransaction: buildOpposite(overrides),
            accounts: seamAccounts,
            canMutate: true,
          }),
        ).toBe(expected);
      });
    });

    it('returns false for a balance adjustment the server locks', () => {
      const transaction = buildSystemExpenseTransaction({
        accountId: destMonobankAccount.id,
        isLockedBalanceAdjustment: true,
      });
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: true })).toBe(
        false,
      );
    });

    it('returns true for a planned row on a provider-linked account', () => {
      const transaction = buildSystemExpenseTransaction({ accountId: destMonobankAccount.id, isPlanned: true });
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: true })).toBe(
        true,
      );
    });

    it('returns false for a planned row the caller cannot mutate', () => {
      const transaction = buildSystemExpenseTransaction({ accountId: destMonobankAccount.id, isPlanned: true });
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: false })).toBe(
        false,
      );
    });

    it('returns false for a payment leg', () => {
      const transaction = buildSystemExpenseTransaction({
        accountId: sourceAccount.id!,
        paymentParentId: '00000000-0000-0000-0000-000000000077' as RecordId,
      });
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: true })).toBe(
        false,
      );
    });

    it('returns false for a payment main row with parts', () => {
      const transaction = buildSystemExpenseTransaction({ accountId: sourceAccount.id! });
      transaction.paymentParts = [
        { transactionId: transaction.id },
        { transactionId: '00000000-0000-0000-0000-000000000078' },
      ] as TransactionModel['paymentParts'];
      expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: true })).toBe(
        false,
      );
    });

    it.each([TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio, TRANSACTION_TRANSFER_NATURE.transfer_to_venture])(
      'leaves a %s row to the backend',
      (transferNature) => {
        const transaction = buildSystemExpenseTransaction({ accountId: sourceAccount.id!, transferNature });
        expect(canDeleteTransaction({ transaction, oppositeTransaction: undefined, accounts, canMutate: true })).toBe(
          true,
        );
      },
    );
  });

  describe('isTxEditableAsManual', () => {
    it('is true for any transaction on a manual account', () => {
      expect(isTxEditableAsManual({ transaction: buildSystemExpenseTransaction(), isRecordBankLocked: false })).toBe(
        true,
      );
    });

    it('is false for a synced transaction', () => {
      expect(isTxEditableAsManual({ transaction: buildSystemExpenseTransaction(), isRecordBankLocked: true })).toBe(
        false,
      );
    });

    it('is true for a planned transaction on a synced account', () => {
      expect(
        isTxEditableAsManual({
          transaction: buildSystemExpenseTransaction({ isPlanned: true }),
          isRecordBankLocked: true,
        }),
      ).toBe(true);
    });
  });

  describe('resolveFormIsPlanned', () => {
    const buildForm = (overrides: Partial<UI_FORM_STRUCT>): UI_FORM_STRUCT =>
      ({ type: FORM_TYPES.expense, ...overrides }) as UI_FORM_STRUCT;

    it('is false when the flag was never set', () => {
      expect(resolveFormIsPlanned({ form: buildForm({}) })).toBe(false);
    });

    it('is true for a non-transfer form with the flag set', () => {
      expect(resolveFormIsPlanned({ form: buildForm({ isPlanned: true }) })).toBe(true);
    });

    it('is false for a transfer form even when the flag survived the type switch', () => {
      expect(resolveFormIsPlanned({ form: buildForm({ type: FORM_TYPES.transfer, isPlanned: true }) })).toBe(false);
    });
  });

  describe('resolveOriginalCurrencyPair', () => {
    const JPY = SYSTEM_CURRENCIES.find((item) => item.code === 'JPY')!;

    const buildForm = (overrides: Partial<UI_FORM_STRUCT>): UI_FORM_STRUCT =>
      ({
        type: FORM_TYPES.expense,
        originalAmount: null,
        originalCurrency: null,
        ...overrides,
      }) as UI_FORM_STRUCT;

    it('returns the pair when both fields are filled', () => {
      expect(resolveOriginalCurrencyPair({ form: buildForm({ originalAmount: 1500, originalCurrency: JPY }) })).toEqual(
        {
          state: 'pair',
          originalAmount: 1500,
          originalCurrencyCode: 'JPY',
        },
      );
    });

    it('clears when both fields are empty', () => {
      expect(resolveOriginalCurrencyPair({ form: buildForm({}) })).toEqual({ state: 'clear' });
    });

    it('leaves a half-filled form untouched', () => {
      expect(resolveOriginalCurrencyPair({ form: buildForm({ originalAmount: 1500 }) })).toEqual({
        state: 'untouched',
      });
    });
  });
});

describe('getUnlistedCategoryIds', () => {
  const categories = [
    { id: 'income', subCategories: [{ id: 'salary', subCategories: [] }] },
    { id: 'food', subCategories: [{ id: 'groceries', subCategories: [] }] },
  ] as unknown as FormattedCategory[];

  it('lists only income categories and their subcategories for income', () => {
    const unlisted = getUnlistedCategoryIds({ categories, incomeCategoryIds: ['income'], isIncome: true });
    expect([...unlisted!].sort()).toEqual(['food', 'groceries']);
  });

  it('leaves income categories out for expenses', () => {
    const unlisted = getUnlistedCategoryIds({ categories, incomeCategoryIds: ['income'], isIncome: false });
    expect([...unlisted!].sort()).toEqual(['income', 'salary']);
  });

  it('filters nothing when no income categories are set', () => {
    expect(getUnlistedCategoryIds({ categories, incomeCategoryIds: [], isIncome: true })).toBeUndefined();
  });

  it('filters nothing when the filter would leave the list empty', () => {
    expect(getUnlistedCategoryIds({ categories, incomeCategoryIds: ['deleted'], isIncome: true })).toBeUndefined();
    expect(
      getUnlistedCategoryIds({ categories, incomeCategoryIds: ['income', 'food'], isIncome: false }),
    ).toBeUndefined();
  });
});

describe('realignLoanPayment', () => {
  const uahAccount = getUahAccount() as AccountModel;
  const usdAccount = getUsdAccount() as AccountModel;
  const uahLoan = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan }) as AccountModel;
  const sameCurrency: FormLoanPayment = {
    kind: 'same-currency',
    account: uahLoan,
    principal: 800,
    interest: 150,
    countPrincipalAsSpending: false,
  };
  const crossCurrency: FormLoanPayment = { kind: 'cross-currency', account: uahLoan, amountApplied: 25 };

  it('keeps a payment whose kind matches the source currency', () => {
    expect(realignLoanPayment({ loan: sameCurrency, account: uahAccount })).toBe(sameCurrency);
    expect(realignLoanPayment({ loan: crossCurrency, account: usdAccount })).toBe(crossCurrency);
  });

  it('turns a same-currency payment into a pending cross-currency one when the source leaves the loan currency', () => {
    expect(realignLoanPayment({ loan: sameCurrency, account: usdAccount })).toEqual({
      kind: 'cross-currency',
      account: uahLoan,
      amountApplied: null,
    });
  });

  it('turns a cross-currency payment into a pending same-currency one when the source matches the loan currency', () => {
    expect(realignLoanPayment({ loan: crossCurrency, account: uahAccount })).toEqual({
      kind: 'same-currency',
      account: uahLoan,
      principal: null,
      interest: null,
    });
  });

  it('keeps the payment when there is no source account', () => {
    expect(realignLoanPayment({ loan: crossCurrency, account: null })).toBe(crossCurrency);
    expect(realignLoanPayment({ loan: sameCurrency, account: undefined })).toBe(sameCurrency);
  });
});

describe('loan link accessors', () => {
  const uahLoan = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan }) as AccountModel;
  const uahAccount = getUahAccount() as AccountModel;
  const sameCurrency: FormLoanPayment = { kind: 'same-currency', account: uahLoan, principal: 800, interest: null };
  const crossCurrency: FormLoanPayment = { kind: 'cross-currency', account: uahLoan, amountApplied: 25 };
  const buildForm = (overrides: Partial<UI_FORM_STRUCT>): UI_FORM_STRUCT =>
    ({ type: FORM_TYPES.expense, ...overrides }) as UI_FORM_STRUCT;

  describe('getFormLoanPayment', () => {
    it('returns the payment of an expense', () => {
      expect(getFormLoanPayment({ form: buildForm({ loan: sameCurrency }) })).toBe(sameCurrency);
    });

    it('returns null for an expense whose link was removed', () => {
      expect(getFormLoanPayment({ form: buildForm({ loan: { kind: 'removed' } }) })).toBeNull();
    });

    it.each([FORM_TYPES.transfer, FORM_TYPES.income])('returns null for a %s form', (type) => {
      expect(getFormLoanPayment({ form: buildForm({ type, loan: sameCurrency, toAccount: uahLoan }) })).toBeNull();
    });
  });

  describe('getTransferLoanPayment', () => {
    it('returns a same-currency payment to the transfer destination', () => {
      const form = buildForm({ type: FORM_TYPES.transfer, toAccount: uahLoan, loan: sameCurrency });
      expect(getTransferLoanPayment({ form })).toBe(sameCurrency);
    });

    it('returns null when the destination is another account', () => {
      const form = buildForm({ type: FORM_TYPES.transfer, toAccount: uahAccount, loan: sameCurrency });
      expect(getTransferLoanPayment({ form })).toBeNull();
    });

    it('returns null for an expense', () => {
      expect(getTransferLoanPayment({ form: buildForm({ toAccount: uahLoan, loan: sameCurrency }) })).toBeNull();
    });

    it('returns null for a cross-currency payment', () => {
      const form = buildForm({ type: FORM_TYPES.transfer, toAccount: uahLoan, loan: crossCurrency });
      expect(getTransferLoanPayment({ form })).toBeNull();
    });
  });

  describe('isLoanLinkRemoved', () => {
    it.each([
      { label: 'removed', loan: { kind: 'removed' } as const, expected: true },
      { label: 'a payment', loan: sameCurrency, expected: false },
      { label: 'null', loan: null, expected: false },
      { label: 'no loan', loan: undefined, expected: false },
    ])('is $expected for $label', ({ loan, expected }) => {
      expect(isLoanLinkRemoved({ form: buildForm({ loan }) })).toBe(expected);
    });
  });
});

describe('getPayeeCategory', () => {
  const [archived, active] = [{ ...USER_CATEGORIES[0]!, isArchived: true }, USER_CATEGORIES[1]!];
  const pick = ({ defaultId = null, topId = null }: { defaultId?: string | null; topId?: string | null }) =>
    getPayeeCategory({ categories: [archived, active], defaultCategoryId: defaultId, topCategoryId: topId })?.id;

  it('uses the explicit default even when archived, but skips an archived most-used category', () => {
    expect(pick({ defaultId: archived.id, topId: active.id })).toBe(archived.id);
    expect(pick({ topId: archived.id })).toBeUndefined();
    expect(pick({ topId: active.id })).toBe(active.id);
    expect(pick({})).toBeUndefined();
  });
});
