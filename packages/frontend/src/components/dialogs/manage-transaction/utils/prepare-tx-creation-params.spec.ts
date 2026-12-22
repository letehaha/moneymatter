import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import type { FormattedCategory } from '@/common/types';
import {
  ACCOUNT_CATEGORIES,
  type AccountModel,
  PAYMENT_TYPES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type TransactionModel,
  type RecordId,
} from '@bt/shared/types';
import { SYSTEM_CURRENCIES } from '@tests/mocks';
import { describe, expect, it } from 'vitest';

import { FORM_TYPES, type FormLoanPayment, UI_FORM_STRUCT } from '../types';
import { prepareTxCreationParams } from './prepare-tx-creation-params';

const createMockAccount = (overrides: Partial<AccountModel> = {}): AccountModel =>
  ({
    id: '00000000-0000-0000-0000-000000000001' as RecordId,
    name: 'Test Account',
    currencyCode: 'USD',
    currentBalance: 1000,
    ...overrides,
  }) as AccountModel;

const createMockCategory = (overrides: Partial<FormattedCategory> = {}): FormattedCategory =>
  ({
    id: '00000000-0000-0000-0000-000000000001' as RecordId,
    name: 'Test Category',
    subCategories: [],
    ...overrides,
  }) as FormattedCategory;

const createMockTransaction = (overrides: Partial<TransactionModel> = {}): TransactionModel =>
  ({
    id: '00000000-0000-0000-0000-000000000100' as RecordId,
    amount: 500,
    accountId: '00000000-0000-0000-0000-000000000001' as RecordId,
    categoryId: '00000000-0000-0000-0000-000000000001' as RecordId,
    transactionType: TRANSACTION_TYPES.expense,
    transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    paymentType: PAYMENT_TYPES.creditCard,
    time: new Date('2024-01-15'),
    note: 'Test note',
    transferId: null,
    ...overrides,
  }) as TransactionModel;

const createBaseForm = (overrides: Partial<UI_FORM_STRUCT> = {}): UI_FORM_STRUCT => ({
  amount: 100,
  account: createMockAccount(),
  toAccount: undefined,
  category: createMockCategory(),
  time: new Date('2024-01-15T12:00:00Z'),
  paymentType: { value: PAYMENT_TYPES.creditCard, label: 'Credit Card' },
  note: 'Test note',
  type: FORM_TYPES.expense,
  targetAmount: undefined,
  refundedByTxs: undefined,
  refundsTx: undefined,
  originalCurrency: null,
  ...overrides,
});

describe('prepareTxCreationParams', () => {
  describe('basic transactions', () => {
    it('creates expense transaction params', () => {
      const form = createBaseForm({ type: FORM_TYPES.expense });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result).toEqual({
        amount: 100,
        note: 'Test note',
        time: form.time.toUTCString(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: PAYMENT_TYPES.creditCard,
        accountId: '00000000-0000-0000-0000-000000000001' as RecordId,
        categoryId: '00000000-0000-0000-0000-000000000001' as RecordId,
        // Always present: an explicit `tagIds` (even empty) tells the backend
        // the client already computed the final tag set, so it skips
        // auto-applying the payee's default tags.
        tagIds: [],
      });
    });

    it('creates income transaction params', () => {
      const form = createBaseForm({ type: FORM_TYPES.income });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result).toMatchObject({
        transactionType: TRANSACTION_TYPES.income,
        categoryId: '00000000-0000-0000-0000-000000000001' as RecordId,
      });
    });

    it('throws when the category was cleared, instead of posting a body the API rejects', () => {
      const form = createBaseForm({ type: FORM_TYPES.expense, category: null });

      expect(() =>
        prepareTxCreationParams({
          form,
          isTransferTx: false,
          isCurrenciesDifferent: false,
        }),
      ).toThrow('A non-transfer transaction cannot be created without a category');
    });

    it('sends trimmed detail fields and omits blank ones', () => {
      const filled = prepareTxCreationParams({
        form: createBaseForm({
          externalUrl: ' https://a.example/1 ',
          externalReference: ' A-1 ',
          latitude: 1,
          longitude: 2,
        }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });
      expect(filled).toMatchObject({
        externalUrl: 'https://a.example/1',
        externalReference: 'A-1',
        location: { latitude: 1, longitude: 2 },
      });

      const blank = prepareTxCreationParams({
        form: createBaseForm({ externalUrl: '  ', externalReference: '', latitude: null, longitude: null }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });
      expect(blank.externalUrl).toBeUndefined();
      expect(blank.externalReference).toBeUndefined();
      expect(blank.location).toBeNull();
    });
  });

  describe('transfer transactions', () => {
    it('creates transfer with same currency', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: createMockAccount({
          id: '00000000-0000-0000-0000-000000000002' as RecordId,
          name: 'Destination Account',
        }),
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result).toMatchObject({
        transactionType: TRANSACTION_TYPES.expense,
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        destinationAccountId: '00000000-0000-0000-0000-000000000002',
        destinationAmount: 100,
      });
      expect(result.categoryId).toBeUndefined();
    });

    it('creates transfer with different currencies', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: createMockAccount({ id: '00000000-0000-0000-0000-000000000002' as RecordId, currencyCode: 'EUR' }),
        targetAmount: 90,
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: true,
      });

      expect(result).toMatchObject({
        destinationAmount: 90,
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      });
    });

    it('stamps transfer_to_loan when the destination is a loan-category account', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: createMockAccount({
          id: '00000000-0000-0000-0000-000000000002' as RecordId,
          name: 'Loan Account',
          accountCategory: ACCOUNT_CATEGORIES.loan,
        }),
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: '00000000-0000-0000-0000-000000000002',
        destinationAmount: 100,
        categoryId: '00000000-0000-0000-0000-000000000001',
      });

      const withoutCategory = prepareTxCreationParams({
        form: { ...form, category: null },
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });
      expect(withoutCategory).not.toHaveProperty('categoryId');
    });

    const loanDestination = createMockAccount({
      id: '00000000-0000-0000-0000-000000000002' as RecordId,
      accountCategory: ACCOUNT_CATEGORIES.loan,
    });
    const buildTransferLoan = (
      overrides: Partial<Extract<FormLoanPayment, { kind: 'same-currency' }>> = {},
    ): FormLoanPayment => ({
      kind: 'same-currency',
      account: loanDestination,
      principal: 80,
      interest: null,
      ...overrides,
    });

    it('sends the loan principal as the destination amount of a same-currency loan payment', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: loanDestination,
        loan: buildTransferLoan(),
      });

      const result = prepareTxCreationParams({ form, isTransferTx: true, isCurrenciesDifferent: false });

      expect(result.amount).toBe(100);
      expect(result.destinationAmount).toBe(80);
    });

    it.each([true, false])('forwards countPrincipalAsSpending=%s of a loan payment', (value) => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: loanDestination,
        loan: buildTransferLoan({ countPrincipalAsSpending: value }),
      });

      const result = prepareTxCreationParams({ form, isTransferTx: true, isCurrenciesDifferent: false });

      expect(result.countPrincipalAsSpending).toBe(value);
    });

    it('omits countPrincipalAsSpending when the form leaves it unset', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: loanDestination,
        loan: buildTransferLoan(),
      });

      const result = prepareTxCreationParams({ form, isTransferTx: true, isCurrenciesDifferent: false });

      expect(result).not.toHaveProperty('countPrincipalAsSpending');
    });

    it.each([
      { interest: 40, sent: 40 },
      { interest: 0, sent: 0 },
      { interest: null, sent: undefined },
    ])('sends loanInterest $interest of a loan payment as $sent', ({ interest, sent }) => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: loanDestination,
        loan: buildTransferLoan({ interest }),
      });

      const result = prepareTxCreationParams({ form, isTransferTx: true, isCurrenciesDifferent: false });

      expect(result.loanInterest).toBe(sent);
    });

    it('stamps common_transfer when the destination is not a loan-category account', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: createMockAccount({
          id: '00000000-0000-0000-0000-000000000002' as RecordId,
          accountCategory: ACCOUNT_CATEGORIES.general,
        }),
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.common_transfer);
    });
  });

  describe('loan payment from an expense', () => {
    const LOAN_ID = '00000000-0000-0000-0000-000000000009' as RecordId;
    const usdLoan = createMockAccount({ id: LOAN_ID, currencyCode: 'USD', accountCategory: ACCOUNT_CATEGORIES.loan });
    const eurLoan = createMockAccount({ id: LOAN_ID, currencyCode: 'EUR', accountCategory: ACCOUNT_CATEGORIES.loan });
    const create = (overrides: Parameters<typeof createBaseForm>[0]) =>
      prepareTxCreationParams({
        form: createBaseForm({
          type: FORM_TYPES.expense,
          tagIds: ['tag-1'],
          payeeId: 'payee-1',
          ...overrides,
        }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

    it('sends the expense fields together with the transfer fields of a same-currency payment', () => {
      const result = create({
        loan: { kind: 'same-currency', account: usdLoan, principal: 70, interest: 20, countPrincipalAsSpending: false },
      });

      expect(result).toEqual({
        amount: 100,
        note: 'Test note',
        time: new Date('2024-01-15T12:00:00Z').toUTCString(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: PAYMENT_TYPES.creditCard,
        accountId: '00000000-0000-0000-0000-000000000001',
        tagIds: ['tag-1'],
        categoryId: '00000000-0000-0000-0000-000000000001',
        payeeId: 'payee-1',
        payeeLocked: true,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: LOAN_ID,
        destinationAmount: 70,
        loanInterest: 20,
        countPrincipalAsSpending: false,
      });
    });

    it('sends the loan-side amount of a cross-currency payment', () => {
      const result = create({ loan: { kind: 'cross-currency', account: eurLoan, amountApplied: 92 } });

      expect(result).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: LOAN_ID,
        destinationAmount: 92,
        categoryId: '00000000-0000-0000-0000-000000000001',
      });
      expect(result).not.toHaveProperty('countPrincipalAsSpending');
    });

    it('drops splits, the asset link, refunds, the plan flag and the original-currency pair', () => {
      const result = create({
        loan: { kind: 'same-currency', account: usdLoan, principal: null, interest: null },
        splits: [{ category: createMockCategory(), amount: 30 }],
        linkedAssetId: 'asset-1' as RecordId,
        refundsTx: [{ transaction: createMockTransaction({ transactionType: TRANSACTION_TYPES.income }) }],
        isPlanned: true,
        originalAmount: 1500,
        originalCurrency: SYSTEM_CURRENCIES.find((item) => item.code === 'JPY')!,
      });

      for (const key of ['splits', 'linkedAssetId', 'refundsTargets', 'isPlanned', 'originalAmount']) {
        expect(result).not.toHaveProperty(key);
      }
    });

    it('ignores a loan left on a form that is no longer an expense', () => {
      const result = create({
        type: FORM_TYPES.income,
        loan: { kind: 'same-currency', account: usdLoan, principal: null, interest: null },
      });

      expect(result.transferNature).toBeUndefined();
      expect(result).not.toHaveProperty('destinationAccountId');
    });
  });

  describe('out of wallet transfers', () => {
    it('handles "from" account as out of wallet (income)', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        account: OUT_OF_WALLET_ACCOUNT_MOCK,
        toAccount: createMockAccount({ id: '00000000-0000-0000-0000-000000000002' as RecordId }),
        targetAmount: 100,
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result).toMatchObject({
        transactionType: TRANSACTION_TYPES.income,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
        accountId: '00000000-0000-0000-0000-000000000002' as RecordId,
        amount: 100,
      });
      expect(result.destinationAccountId).toBeUndefined();
      expect(result.destinationAmount).toBeUndefined();
    });

    it('handles "to" account as out of wallet (expense)', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        account: createMockAccount({ id: '00000000-0000-0000-0000-000000000001' as RecordId }),
        toAccount: OUT_OF_WALLET_ACCOUNT_MOCK,
        amount: 100,
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result).toMatchObject({
        transactionType: TRANSACTION_TYPES.expense,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
        accountId: '00000000-0000-0000-0000-000000000001' as RecordId,
        amount: 100,
      });
      expect(result.destinationAccountId).toBeUndefined();
      expect(result.destinationAmount).toBeUndefined();
    });
  });

  describe('refund transactions', () => {
    const ORIGINAL_ID = '00000000-0000-0000-0000-000000000050' as RecordId;
    const income = createMockTransaction({ id: ORIGINAL_ID, transactionType: TRANSACTION_TYPES.income });
    const create = (overrides: Parameters<typeof createBaseForm>[0]) =>
      prepareTxCreationParams({
        form: createBaseForm({ type: FORM_TYPES.expense, ...overrides }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

    // An expense form refunds an income original (opposite type), which is the only
    // shape the backend accepts.
    it('sends a whole-refund target for an opposite-type link', () => {
      expect(create({ refundsTx: [{ transaction: income }] }).refundsTargets).toEqual([
        { txId: ORIGINAL_ID, splitId: null, amount: null },
      ]);
    });

    it('sends the split and share of a partial link', () => {
      const result = create({ refundsTx: [{ transaction: income, splitId: 'split-uuid-123', amount: 40 }] });

      expect(result.refundsTargets).toEqual([{ txId: ORIGINAL_ID, splitId: 'split-uuid-123', amount: 40 }]);
    });

    it('sends every purchase of a refund shared across several, dropping zero shares', () => {
      const other = createMockTransaction({
        id: '00000000-0000-0000-0000-000000000051' as RecordId,
        transactionType: TRANSACTION_TYPES.income,
      });
      const unreached = createMockTransaction({
        id: '00000000-0000-0000-0000-000000000052' as RecordId,
        transactionType: TRANSACTION_TYPES.income,
      });

      const result = create({
        refundsTx: [
          { transaction: income, amount: 30 },
          { transaction: other, amount: 20 },
          { transaction: unreached, amount: 0 },
        ],
      });

      expect(result.refundsTargets).toEqual([
        { txId: ORIGINAL_ID, splitId: null, amount: 30 },
        { txId: other.id, splitId: null, amount: 20 },
      ]);
    });

    it('sends the target for an income form refunding an expense original', () => {
      const expense = createMockTransaction({ id: ORIGINAL_ID, transactionType: TRANSACTION_TYPES.expense });

      const result = create({ type: FORM_TYPES.income, refundsTx: [{ transaction: expense }] });

      expect(result.refundsTargets?.[0]?.txId).toBe(ORIGINAL_ID);
    });

    // Defense-in-depth: a stale same-type link left over from a type toggle must never
    // reach the API, since the backend rejects it with a 422.
    it('omits the links when any linked transaction has the same type as the form', () => {
      const expense = createMockTransaction({
        id: '00000000-0000-0000-0000-000000000051' as RecordId,
        transactionType: TRANSACTION_TYPES.expense,
      });

      const result = create({ refundsTx: [{ transaction: income }, { transaction: expense }] });

      expect(result).not.toHaveProperty('refundsTargets');
    });

    it('never sends the refund link for a planned transaction', () => {
      const result = create({
        isPlanned: true,
        refundsTx: [{ transaction: income, splitId: 'split-uuid-123', amount: 40 }],
      });

      expect(result.isPlanned).toBe(true);
      expect(result).not.toHaveProperty('refundsTargets');
    });

    it('does not send refundsTargets when refundsTx is undefined', () => {
      expect(create({ refundsTx: undefined })).not.toHaveProperty('refundsTargets');
    });
  });

  describe('planned transactions', () => {
    it('sends isPlanned when the flag is checked', () => {
      const form = createBaseForm({ type: FORM_TYPES.expense, isPlanned: true });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result.isPlanned).toBe(true);
    });

    it('omits isPlanned when the flag is not set', () => {
      const form = createBaseForm({ type: FORM_TYPES.expense });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result).not.toHaveProperty('isPlanned');
    });

    it('never sends isPlanned in a transfer payload', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: createMockAccount({ id: '00000000-0000-0000-0000-000000000002' as RecordId }),
        // Stale flag the reset watch would have cleared already.
        isPlanned: true,
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result).not.toHaveProperty('isPlanned');
    });
  });

  describe('linkedAssetId', () => {
    const FLAT = '00000000-0000-0000-0000-0000000000a1' as RecordId;

    it('sends the asset of an income or expense', () => {
      const result = prepareTxCreationParams({
        form: createBaseForm({ linkedAssetId: FLAT }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result.linkedAssetId).toBe(FLAT);
    });

    it('omits an empty one', () => {
      const result = prepareTxCreationParams({
        form: createBaseForm({ linkedAssetId: null }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result).not.toHaveProperty('linkedAssetId');
    });

    it('omits it from a transfer', () => {
      const result = prepareTxCreationParams({
        form: createBaseForm({
          type: FORM_TYPES.transfer,
          toAccount: createMockAccount({ id: '00000000-0000-0000-0000-000000000002' as RecordId }),
          linkedAssetId: FLAT,
        }),
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result).not.toHaveProperty('linkedAssetId');
    });
  });

  describe('excludeFromStats', () => {
    it('sends the flag when it is on', () => {
      const result = prepareTxCreationParams({
        form: createBaseForm({ excludeFromStats: true }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result.excludeFromStats).toBe(true);
    });

    it.each([false, undefined])('omits the flag when it is %s', (excludeFromStats) => {
      const result = prepareTxCreationParams({
        form: createBaseForm({ excludeFromStats }),
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result).not.toHaveProperty('excludeFromStats');
    });

    it('sends the flag in a transfer payload', () => {
      const result = prepareTxCreationParams({
        form: createBaseForm({
          type: FORM_TYPES.transfer,
          toAccount: createMockAccount({ id: '00000000-0000-0000-0000-000000000002' as RecordId }),
          excludeFromStats: true,
        }),
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result.excludeFromStats).toBe(true);
    });
  });

  describe('original currency pair', () => {
    const JPY = SYSTEM_CURRENCIES.find((item) => item.code === 'JPY')!;

    it('sends both fields when the pair is complete', () => {
      const form = createBaseForm({ originalAmount: 1500, originalCurrency: JPY });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result.originalAmount).toBe(1500);
      expect(result.originalCurrencyCode).toBe('JPY');
    });

    it('drops a half-filled pair', () => {
      const form = createBaseForm({ originalAmount: 1500, originalCurrency: null });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: false,
        isCurrenciesDifferent: false,
      });

      expect(result).not.toHaveProperty('originalAmount');
      expect(result).not.toHaveProperty('originalCurrencyCode');
    });

    it('never sends the pair in a transfer payload', () => {
      const form = createBaseForm({
        type: FORM_TYPES.transfer,
        toAccount: createMockAccount({ id: '00000000-0000-0000-0000-000000000002' as RecordId }),
        originalAmount: 1500,
        originalCurrency: JPY,
      });

      const result = prepareTxCreationParams({
        form,
        isTransferTx: true,
        isCurrenciesDifferent: false,
      });

      expect(result).not.toHaveProperty('originalAmount');
      expect(result).not.toHaveProperty('originalCurrencyCode');
    });
  });

  describe('splits', () => {
    it('sends each split with its tags, and no tag list for a split without one', () => {
      const food = createMockCategory({ id: 'food' as RecordId });
      const home = createMockCategory({ id: 'home' as RecordId });
      const form = createBaseForm({
        splits: [
          { category: food, amount: 30, note: 'lunch', tagIds: ['t1', 't2'] },
          { category: home, amount: 20 },
        ],
      });

      const result = prepareTxCreationParams({ form, isTransferTx: false, isCurrenciesDifferent: false });

      expect(result.splits).toEqual([
        { categoryId: 'food', amount: 30, note: 'lunch', tagIds: ['t1', 't2'] },
        { categoryId: 'home', amount: 20, note: undefined },
      ]);
      expect(result.splits![1]!.tagIds).toBeUndefined();
    });
  });
});
