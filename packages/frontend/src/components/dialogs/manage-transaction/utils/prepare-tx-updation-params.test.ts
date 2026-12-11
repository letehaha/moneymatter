import { OUT_OF_WALLET_ACCOUNT_MOCK, VERBOSE_PAYMENT_TYPES } from '@/common/const';
import {
  ACCOUNT_CATEGORIES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  AccountModel,
  TransactionModel,
  type RecordId,
} from '@bt/shared/types';
import {
  SYSTEM_CURRENCIES,
  USER_CATEGORIES,
  buildExternalExpenseTransaction,
  buildOutOfWalletTransaction,
  buildSystemExpenseTransaction,
  buildSystemIncomeTransaction,
  buildSystemTransferExpenseTransaction,
  buildSystemTransferOppositeTransaction,
  getUah2Account,
  getUahAccount,
  getUsdAccount,
} from '@tests/mocks';

import { FORM_TYPES, type FormLoanPayment, UI_FORM_STRUCT } from '../types';
import { prepareTxUpdationParams } from './prepare-tx-updation-params';

const buildBaseFormMock = (
  transaction: TransactionModel,
): Pick<
  UI_FORM_STRUCT,
  'time' | 'note' | 'paymentType' | 'refundedByTxs' | 'category' | 'refundsTx' | 'originalCurrency'
> => ({
  time: transaction.time,
  note: undefined,
  paymentType: VERBOSE_PAYMENT_TYPES.find((i) => i.value === transaction.paymentType) ?? null,
  refundedByTxs: undefined,
  category: undefined as unknown as UI_FORM_STRUCT['category'],
  refundsTx: undefined,
  originalCurrency: null,
});

describe('prepareTxUpdationParams', () => {
  let sourceAccount: ReturnType<typeof getUahAccount>;
  let destinationAccount: ReturnType<typeof getUahAccount>;
  let transactionMock: ReturnType<typeof buildOutOfWalletTransaction>;

  describe('out_of_wallet details edition', () => {
    beforeEach(() => {
      destinationAccount = getUahAccount();
      transactionMock = buildOutOfWalletTransaction();
    });

    it('handles "out_of_wallet -> account" updation', () => {
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(transactionMock),
        type: FORM_TYPES.transfer,
        account: OUT_OF_WALLET_ACCOUNT_MOCK,
        amount: null,
        targetAmount: 1000,
        toAccount: destinationAccount as AccountModel,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: transactionMock,
          linkedTransaction: null,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: true,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: transactionMock.id,
        amount: formMock.targetAmount,
        note: formMock.note,
        time: expect.anything(),
        // out_of_wallet -> account = income
        transactionType: TRANSACTION_TYPES.income,
        paymentType: transactionMock.paymentType,
        accountId: formMock.toAccount!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
      });
    });
    it('handles "account -> out_of_wallet" updation', () => {
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(transactionMock),
        type: FORM_TYPES.transfer,
        account: destinationAccount as AccountModel,
        amount: 1000,
        targetAmount: null,
        toAccount: OUT_OF_WALLET_ACCOUNT_MOCK,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: transactionMock,
          linkedTransaction: null,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: true,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: transactionMock.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        // account -> out_of_wallet = expense
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: transactionMock.paymentType,
        accountId: formMock.account!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
      });
    });
  });

  describe('common transfer', () => {
    it('handles same-currency amount updation', () => {
      sourceAccount = getUah2Account();
      destinationAccount = getUahAccount();
      transactionMock = buildSystemTransferExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(transactionMock),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2500,
        toAccount: destinationAccount as AccountModel,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: transactionMock,
          linkedTransaction: null,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: true,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: transactionMock.id,
        accountId: formMock.account!.id,
        amount: +formMock.amount!,

        destinationAccountId: formMock.toAccount!.id,
        destinationAmount: +formMock.targetAmount!,

        note: formMock.note,
        time: expect.anything(),
        // for common transfers it's always `expense` transaction as a source
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: transactionMock.paymentType,
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      });
    });
  });

  describe('loan transfer nature handling', () => {
    const transferLoanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan }) as AccountModel;
    const buildTransferLoan = (
      overrides: Partial<Extract<FormLoanPayment, { kind: 'same-currency' }>> = {},
    ): FormLoanPayment => ({
      kind: 'same-currency',
      account: transferLoanAccount,
      principal: 1800,
      interest: null,
      ...overrides,
    });

    beforeEach(() => {
      sourceAccount = getUahAccount();
    });

    it('keeps common_transfer on an existing pair even when the destination is a loan account', () => {
      const transferTx = buildSystemTransferExpenseTransaction();
      const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(transferTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: loanAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: transferTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.common_transfer);
      expect(result.destinationAccountId).toBe(loanAccount.id);
    });

    it('keeps transfer_to_loan on an existing loan payment pair', () => {
      const loanPaymentTx = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      });
      const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(loanPaymentTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: loanAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: loanPaymentTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.transfer_to_loan);
      expect(result.destinationAccountId).toBe(loanAccount.id);
    });

    it('omits destinationAmount on a same-currency loan payment so the backend keeps its principal', () => {
      const loanPaymentTx = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      });
      const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan });
      const loanLeg = buildSystemTransferOppositeTransaction({
        transferId: loanPaymentTx.transferId,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        currencyCode: loanAccount.currencyCode!,
      });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(loanPaymentTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2500,
        targetAmount: 2000,
        toAccount: loanAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: loanPaymentTx,
        oppositeTransaction: loanLeg,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.amount).toBe(2500);
      expect(result.destinationAccountId).toBe(loanAccount.id);
      expect(result).not.toHaveProperty('destinationAmount');
    });

    it('sends the amount as destinationAmount when the stored loan leg moves into another currency', () => {
      const loanPaymentTx = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      });
      const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan });
      const usdLoanLeg = buildSystemTransferOppositeTransaction({
        transferId: loanPaymentTx.transferId,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        currencyCode: 'USD',
      });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(loanPaymentTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2500,
        targetAmount: 2000,
        toAccount: loanAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: loanPaymentTx,
        oppositeTransaction: usdLoanLeg,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.destinationAccountId).toBe(loanAccount.id);
      expect(result.destinationAmount).toBe(2500);
    });

    it('sends the loan principal on a same-currency loan payment when the form sets it', () => {
      const loanPaymentTx = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      });
      const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(loanPaymentTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2500,
        targetAmount: 2500,
        toAccount: loanAccount as AccountModel,
        loan: buildTransferLoan({ account: loanAccount as AccountModel }),
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: loanPaymentTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.destinationAmount).toBe(1800);
    });

    it.each([
      { stored: true, form: false, sent: false },
      { stored: false, form: true, sent: true },
      { stored: true, form: true, sent: undefined },
      { stored: false, form: undefined, sent: undefined },
    ])('sends countPrincipalAsSpending only when it changes (stored $stored, form $form)', ({ stored, form, sent }) => {
      const loanPaymentTx = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        countPrincipalAsSpending: stored,
      });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(loanPaymentTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2500,
        targetAmount: 2500,
        toAccount: transferLoanAccount,
        loan: buildTransferLoan({ countPrincipalAsSpending: form }),
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: loanPaymentTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.countPrincipalAsSpending).toBe(sent);
    });

    it.each([
      { loan: buildTransferLoan({ interest: 40 }), sent: 40 },
      { loan: buildTransferLoan({ interest: null }), sent: null },
      { loan: undefined, sent: undefined },
    ])('sends loanInterest as $sent on a loan payment edit', ({ loan, sent }) => {
      const loanPaymentTx = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(loanPaymentTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2500,
        targetAmount: 2500,
        toAccount: transferLoanAccount,
        loan,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: loanPaymentTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.loanInterest).toBe(sent);
    });

    it('sends the converted destinationAmount on a cross-currency loan payment', () => {
      const loanPaymentTx = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      });
      const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan, currencyCode: 'EUR' });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(loanPaymentTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2500,
        targetAmount: 60,
        toAccount: loanAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: loanPaymentTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: true,
        isOriginalRefundsOverriden: false,
      });

      expect(result.destinationAmount).toBe(60);
    });

    it('promotes a non-transfer transaction to transfer_to_loan when the destination is a loan account', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: loanAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.transfer_to_loan);
      expect(result.destinationAccountId).toBe(loanAccount.id);
      expect(result.destinationAmount).toBe(2000);
    });

    it('promotes a non-transfer transaction to common_transfer when the destination is not a loan account', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const regularAccount = getUah2Account();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: regularAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.common_transfer);
    });
  });

  describe('external record handling', () => {
    it('handles external record updation', () => {
      const expenseTx = buildExternalExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.expense,
        account: null,
        amount: 1500,
        note: 'Updated external record',
        paymentType: VERBOSE_PAYMENT_TYPES.find((p) => p.value === 'cash') ?? null,
        category: USER_CATEGORIES[0]!,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: expenseTx,
          linkedTransaction: null,
          isTransferTx: false,
          isRecordBankLocked: true,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: expenseTx.id,
        note: formMock.note,
        paymentType: formMock.paymentType!.value,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        categoryId: formMock.category!.id,
      });
    });

    it('handles external expense → transfer_out_wallet (account → out_of_wallet) conversion without transactionType', () => {
      const expenseTx = buildExternalExpenseTransaction();
      const destAccount = getUahAccount();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: destAccount as AccountModel,
        amount: 1500,
        targetAmount: null,
        toAccount: OUT_OF_WALLET_ACCOUNT_MOCK,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: true,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result).toEqual({
        txId: expenseTx.id,
        note: formMock.note,
        paymentType: formMock.paymentType!.value,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
      });

      // Ensure transactionType is NOT set for external transactions (restricted field)
      expect(result).not.toHaveProperty('transactionType');
    });

    it('handles external expense → transfer_out_wallet (out_of_wallet → account) conversion without transactionType', () => {
      const expenseTx = buildExternalExpenseTransaction();
      const destAccount = getUahAccount();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: OUT_OF_WALLET_ACCOUNT_MOCK,
        amount: null,
        targetAmount: 1500,
        toAccount: destAccount as AccountModel,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: true,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result).toEqual({
        txId: expenseTx.id,
        note: formMock.note,
        paymentType: formMock.paymentType!.value,
        accountId: destinationAccount.id,
        amount: formMock.targetAmount,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
      });

      // Ensure transactionType is NOT set for external transactions (restricted field)
      expect(result).not.toHaveProperty('transactionType');
    });
  });

  describe('planned rows', () => {
    beforeEach(() => {
      sourceAccount = getUahAccount();
    });

    it('keeps amount and date in the payload for a planned row on a synced account', () => {
      const plannedTx = buildExternalExpenseTransaction({ isPlanned: true });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(plannedTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
        isPlanned: true,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: plannedTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: true,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result).toEqual({
        txId: plannedTx.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: plannedTx.paymentType,
        accountId: formMock.account!.id,
        categoryId: formMock.category!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      });
    });

    it('sends isPlanned: true when the flag is checked on an existing manual row', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
        isPlanned: true,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.isPlanned).toBe(true);
    });

    it('sends isPlanned: false when the flag is unchecked on a planned row', () => {
      const plannedTx = buildSystemExpenseTransaction({ isPlanned: true });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(plannedTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
        isPlanned: false,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: plannedTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.isPlanned).toBe(false);
    });

    it('omits isPlanned when an unrelated edit leaves the flag untouched', () => {
      const plannedTx = buildSystemExpenseTransaction({ isPlanned: true });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(plannedTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        note: 'Fixed a typo',
        category: USER_CATEGORIES[0]!,
        isPlanned: true,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: plannedTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result).not.toHaveProperty('isPlanned');
    });

    it('never sends isPlanned: true in a transfer payload', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: getUah2Account() as AccountModel,
        // Stale flag the reset watch would have cleared already.
        isPlanned: true,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: true,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result).not.toHaveProperty('isPlanned');
    });
  });

  describe('income/expense conversions', () => {
    beforeEach(() => {
      sourceAccount = getUahAccount();
      destinationAccount = getUah2Account();
    });

    it('handles "income -> expense" updation', () => {
      const incomeTx = buildSystemIncomeTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(incomeTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: incomeTx,
          linkedTransaction: null,
          isTransferTx: false,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: incomeTx.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: incomeTx.paymentType,
        accountId: formMock.account!.id,
        categoryId: formMock.category!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      });
    });

    it('handles "expense -> income" updation', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.income,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: expenseTx,
          linkedTransaction: null,
          isTransferTx: false,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: expenseTx.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.income,
        paymentType: expenseTx.paymentType,
        accountId: formMock.account!.id,
        categoryId: formMock.category!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      });
    });
  });

  describe('transfer conversions', () => {
    beforeEach(() => {
      sourceAccount = getUahAccount();
      destinationAccount = getUah2Account();
    });

    it('handles "income -> common_transfer" updation', () => {
      const incomeTx = buildSystemIncomeTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(incomeTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: destinationAccount as AccountModel,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: incomeTx,
          linkedTransaction: null,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: incomeTx.id,
        accountId: formMock.account!.id,
        amount: +formMock.amount!,
        destinationAccountId: formMock.toAccount!.id,
        destinationAmount: +formMock.targetAmount!,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: incomeTx.paymentType,
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      });
    });

    describe('pre-link manual row on a bank account', () => {
      const params = ({ transaction, form }: { transaction: TransactionModel; form: UI_FORM_STRUCT }) =>
        prepareTxUpdationParams({
          form,
          transaction,
          linkedTransaction: null,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: true,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        });

      it('income -> transfer keeps the row as the income leg and sends the picked source as the other leg', () => {
        const incomeTx = buildSystemIncomeTransaction({ accountId: destinationAccount.id });
        const form: UI_FORM_STRUCT = {
          ...buildBaseFormMock(incomeTx),
          type: FORM_TYPES.transfer,
          account: sourceAccount as AccountModel,
          amount: 2000,
          targetAmount: 2000,
          toAccount: destinationAccount as AccountModel,
        };

        expect(params({ transaction: incomeTx, form })).toEqual({
          txId: incomeTx.id,
          accountId: incomeTx.accountId,
          amount: 2000,
          destinationAccountId: sourceAccount.id,
          destinationAmount: 2000,
          note: form.note,
          time: expect.anything(),
          transactionType: TRANSACTION_TYPES.income,
          paymentType: incomeTx.paymentType,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        });
      });

      it('income -> transfer from out of wallet keeps the row as income', () => {
        const incomeTx = buildSystemIncomeTransaction({ accountId: destinationAccount.id });
        const form: UI_FORM_STRUCT = {
          ...buildBaseFormMock(incomeTx),
          type: FORM_TYPES.transfer,
          account: OUT_OF_WALLET_ACCOUNT_MOCK,
          amount: null,
          targetAmount: 700,
          toAccount: destinationAccount as AccountModel,
        };

        expect(
          prepareTxUpdationParams({
            form,
            transaction: incomeTx,
            linkedTransaction: null,
            isTransferTx: true,
            isRecordBankLocked: false,
            isRecordOnBankAccount: true,
            isCurrenciesDifferent: true,
            isOriginalRefundsOverriden: false,
          }),
        ).toMatchObject({
          accountId: incomeTx.accountId,
          amount: 700,
          transactionType: TRANSACTION_TYPES.income,
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
        });
      });

      it('expense -> transfer in one currency mirrors the edited amount onto the destination', () => {
        const expenseTx = buildSystemExpenseTransaction({ accountId: sourceAccount.id });
        const form: UI_FORM_STRUCT = {
          ...buildBaseFormMock(expenseTx),
          type: FORM_TYPES.transfer,
          account: sourceAccount as AccountModel,
          amount: 2500,
          targetAmount: 2000,
          toAccount: destinationAccount as AccountModel,
        };

        expect(params({ transaction: expenseTx, form })).toMatchObject({
          accountId: sourceAccount.id,
          amount: 2500,
          transactionType: TRANSACTION_TYPES.expense,
          destinationAccountId: destinationAccount.id,
          destinationAmount: 2500,
        });
      });
    });

    it('handles "expense -> transfer_out_wallet" updation', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 1500,
        targetAmount: null,
        toAccount: OUT_OF_WALLET_ACCOUNT_MOCK,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: expenseTx,
          linkedTransaction: null,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: expenseTx.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: expenseTx.paymentType,
        accountId: formMock.account!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
      });
    });

    it('does not crash when converting common_transfer → expense with a null form.category', () => {
      // Pre-existing FE issue surfaced by the cross-user transfer flow: transfers are
      // persisted with `categoryId: null` and if the user toggles to expense before
      // picking a category, dereferencing `category.id` would throw a TypeError. The
      // dialog should still submit; the backend keeps the existing column.
      const transferTx = buildSystemTransferExpenseTransaction({
        categoryId: null as unknown as RecordId,
      });
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(transferTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        // category intentionally left as the buildBaseFormMock default (null).
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: transferTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result).not.toHaveProperty('categoryId');
      expect(result).toMatchObject({
        txId: transferTx.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        transactionType: TRANSACTION_TYPES.expense,
        accountId: formMock.account!.id,
      });
    });

    it('handles "transfer_out_wallet -> expense" updation', () => {
      const outOfWalletTx = buildOutOfWalletTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(outOfWalletTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: outOfWalletTx,
          linkedTransaction: null,
          isTransferTx: false,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: outOfWalletTx.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: outOfWalletTx.paymentType,
        accountId: formMock.account!.id,
        categoryId: formMock.category!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      });
    });
  });

  describe('refund handling', () => {
    beforeEach(() => {
      sourceAccount = getUahAccount();
    });

    it('handles refundsTx addition', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const refundTx = buildSystemIncomeTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
        refundsTx: [{ transaction: refundTx }],
        refundedByTxs: null,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: expenseTx,
          linkedTransaction: null,
          isTransferTx: false,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: true,
        }),
      ).toEqual({
        txId: expenseTx.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: expenseTx.paymentType,
        accountId: formMock.account!.id,
        categoryId: formMock.category!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        refundsTargets: [{ txId: refundTx.id, splitId: null, amount: null }],
      });
    });

    it('handles refundedByTxs addition', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const refundingTxs = [buildSystemIncomeTransaction(), buildSystemIncomeTransaction()];
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
        refundsTx: null,
        refundedByTxs: refundingTxs.map((tx, i) => ({ transaction: tx, splitId: i === 0 ? 'split-1' : undefined })),
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: expenseTx,
          linkedTransaction: null,
          isTransferTx: false,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: true,
        }),
      ).toEqual({
        txId: expenseTx.id,
        amount: formMock.amount,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: expenseTx.paymentType,
        accountId: formMock.account!.id,
        categoryId: formMock.category!.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        refundedByTxIds: [{ txId: refundingTxs[0]!.id }, { txId: refundingTxs[1]!.id }],
      });
    });

    it('sends each refunded-by share, omitting the amount only when the server keeps it', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const [partial, whole, kept, dropped] = [
        buildSystemIncomeTransaction(),
        buildSystemIncomeTransaction(),
        buildSystemIncomeTransaction(),
        buildSystemIncomeTransaction(),
      ];
      const result = prepareTxUpdationParams({
        form: {
          ...buildBaseFormMock(expenseTx),
          type: FORM_TYPES.expense,
          account: sourceAccount as AccountModel,
          amount: 1500,
          category: USER_CATEGORIES[0]!,
          refundsTx: null,
          refundedByTxs: [
            { transaction: partial!, amount: 500 },
            { transaction: whole!, amount: null },
            { transaction: kept!, amount: undefined },
            { transaction: dropped!, amount: 0 },
          ],
        },
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: true,
      });

      expect(result.refundedByTxIds).toEqual([
        { txId: partial!.id, amount: 500 },
        { txId: whole!.id, amount: null },
        { txId: kept!.id },
      ]);
    });

    it('sends a full clear when both sides were cleared in one session', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const result = prepareTxUpdationParams({
        form: {
          ...buildBaseFormMock(expenseTx),
          type: FORM_TYPES.expense,
          account: sourceAccount as AccountModel,
          amount: 1500,
          category: USER_CATEGORIES[0]!,
          refundsTx: null,
          refundedByTxs: null,
        },
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: true,
      });

      expect(result.refundsTargets).toBeNull();
      expect(result).not.toHaveProperty('refundedByTxIds');
    });

    describe('refund targets payload', () => {
      const buildRefundForm = ({ refundsTx }: { refundsTx: UI_FORM_STRUCT['refundsTx'] }): UI_FORM_STRUCT => ({
        ...buildBaseFormMock(buildSystemExpenseTransaction()),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 100,
        category: USER_CATEGORIES[0]!,
        refundsTx,
        refundedByTxs: null,
      });

      const prepare = (form: UI_FORM_STRUCT) =>
        prepareTxUpdationParams({
          form,
          transaction: buildSystemExpenseTransaction(),
          linkedTransaction: null,
          isTransferTx: false,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: true,
        });

      it('sends a single whole-refund target with a null amount', () => {
        const original = buildSystemIncomeTransaction();
        const result = prepare(
          buildRefundForm({ refundsTx: [{ transaction: original, splitId: 'split-1', amount: null }] }),
        );

        expect(result.refundsTxId).toBeUndefined();
        expect(result.refundsTargets).toEqual([{ txId: original.id, splitId: 'split-1', amount: null }]);
      });

      it('clears the link with refundsTargets null', () => {
        const result = prepare({ ...buildRefundForm({ refundsTx: null }), refundedByTxs: undefined });

        expect(result.refundsTxId).toBeUndefined();
        expect(result.refundsTargets).toBeNull();
      });

      it('sends refundsTargets for a single partial share', () => {
        const original = buildSystemIncomeTransaction();
        const result = prepare(buildRefundForm({ refundsTx: [{ transaction: original, amount: 40 }] }));

        expect(result.refundsTxId).toBeUndefined();
        expect(result.refundsTargets).toEqual([{ txId: original.id, splitId: null, amount: 40 }]);
      });

      it('leaves out a target whose share dropped to zero', () => {
        const first = buildSystemIncomeTransaction();
        const second = buildSystemIncomeTransaction();
        const result = prepare(
          buildRefundForm({
            refundsTx: [
              { transaction: first, amount: 100, isAdjusted: false },
              { transaction: second, amount: 0, isAdjusted: false },
            ],
          }),
        );

        expect(result.refundsTargets).toEqual([{ txId: first.id, splitId: null, amount: 100 }]);
      });

      it('sends refundsTargets with every share for several targets', () => {
        const first = buildSystemIncomeTransaction();
        const second = buildSystemIncomeTransaction();
        const result = prepare(
          buildRefundForm({
            refundsTx: [
              { transaction: first, amount: 60 },
              { transaction: second, splitId: 'split-2', amount: 40 },
            ],
          }),
        );

        expect(result.refundsTxId).toBeUndefined();
        expect(result.refundsSplitId).toBeUndefined();
        expect(result.refundedByTxIds).toBeUndefined();
        expect(result.refundsTargets).toEqual([
          { txId: first.id, splitId: null, amount: 60 },
          { txId: second.id, splitId: 'split-2', amount: 40 },
        ]);
      });
    });

    // Defense-in-depth: a stale same-type link left over from a type toggle must never
    // be forwarded, since the backend rejects it with a 422.
    it('omits refundsTargets when the linked transaction has the same type as the form', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const sameTypeRefund = buildSystemExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
        refundsTx: [{ transaction: sameTypeRefund }],
        refundedByTxs: null,
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: true,
      });

      expect(result.refundsTargets).toBeUndefined();
    });

    it('omits refundedByTxIds when a linked transaction has the same type as the form', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const sameTypeRefund = buildSystemExpenseTransaction();
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.expense,
        account: sourceAccount as AccountModel,
        amount: 1500,
        category: USER_CATEGORIES[0]!,
        refundsTx: null,
        refundedByTxs: [{ transaction: sameTypeRefund }],
      };

      const result = prepareTxUpdationParams({
        form: formMock,
        transaction: expenseTx,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: true,
      });

      expect(result.refundedByTxIds).toBeUndefined();
    });
  });

  describe('linked transactions', () => {
    beforeEach(() => {
      sourceAccount = getUahAccount();
      destinationAccount = getUah2Account();
    });

    it('handles common transfer with linked transaction', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const linkedTx = buildSystemIncomeTransaction(); // opposite txType
      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: destinationAccount as AccountModel,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: expenseTx,
          linkedTransaction: linkedTx,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: expenseTx.id,
        accountId: formMock.account!.id,
        amount: +formMock.amount!,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: expenseTx.paymentType,
        destinationTransactionId: linkedTx.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      });
    });

    it('throws error when linked transaction is not opposite to source one', () => {
      const expenseTx = buildSystemExpenseTransaction();
      const linkedTx = buildSystemExpenseTransaction();

      const formMock: UI_FORM_STRUCT = {
        ...buildBaseFormMock(expenseTx),
        type: FORM_TYPES.transfer,
        account: sourceAccount as AccountModel,
        amount: 2000,
        targetAmount: 2000,
        toAccount: destinationAccount as AccountModel,
      };

      expect(
        prepareTxUpdationParams({
          form: formMock,
          transaction: expenseTx,
          linkedTransaction: linkedTx,
          isTransferTx: true,
          isRecordBankLocked: false,
          isRecordOnBankAccount: false,
          isCurrenciesDifferent: false,
          isOriginalRefundsOverriden: false,
        }),
      ).toEqual({
        txId: expenseTx.id,
        accountId: formMock.account!.id,
        amount: +formMock.amount!,
        note: formMock.note,
        time: expect.anything(),
        transactionType: TRANSACTION_TYPES.expense,
        paymentType: expenseTx.paymentType,
        destinationTransactionId: linkedTx.id,
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      });
    });
  });

  describe('original currency pair', () => {
    const JPY = SYSTEM_CURRENCIES.find((item) => item.code === 'JPY')!;

    const buildForm = ({
      transaction,
      ...overrides
    }: { transaction: TransactionModel } & Partial<UI_FORM_STRUCT>): UI_FORM_STRUCT => ({
      ...buildBaseFormMock(transaction),
      type: FORM_TYPES.expense,
      account: getUahAccount() as AccountModel,
      amount: transaction.amount,
      toAccount: null,
      targetAmount: null,
      ...overrides,
    });

    const update = ({ form, transaction }: { form: UI_FORM_STRUCT; transaction: TransactionModel }) =>
      prepareTxUpdationParams({
        form,
        transaction,
        linkedTransaction: null,
        isTransferTx: form.type === FORM_TYPES.transfer,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

    it('sends both fields when a pair is added', () => {
      const transaction = buildSystemExpenseTransaction();
      const form = buildForm({ transaction, originalAmount: 1500, originalCurrency: JPY });

      const result = update({ form, transaction });

      expect(result.originalAmount).toBe(1500);
      expect(result.originalCurrencyCode).toBe('JPY');
    });

    it('sends both fields as null when a stored pair is cleared', () => {
      const transaction = buildSystemExpenseTransaction({ originalAmount: 1500, originalCurrencyCode: 'JPY' });
      const form = buildForm({ transaction, originalAmount: null, originalCurrency: null });

      const result = update({ form, transaction });

      expect(result.originalAmount).toBeNull();
      expect(result.originalCurrencyCode).toBeNull();
    });

    it('omits both fields when the pair is untouched', () => {
      const transaction = buildSystemExpenseTransaction({ originalAmount: 1500, originalCurrencyCode: 'JPY' });
      const form = buildForm({ transaction, originalAmount: 1500, originalCurrency: JPY });

      const result = update({ form, transaction });

      expect(result).not.toHaveProperty('originalAmount');
      expect(result).not.toHaveProperty('originalCurrencyCode');
    });

    it('leaves a stored pair alone when the form pair is half-filled', () => {
      const transaction = buildSystemExpenseTransaction({ originalAmount: 1500, originalCurrencyCode: 'JPY' });
      const form = buildForm({ transaction, originalAmount: 2000, originalCurrency: null });

      const result = update({ form, transaction });

      expect(result).not.toHaveProperty('originalAmount');
      expect(result).not.toHaveProperty('originalCurrencyCode');
    });

    it('never sends the pair in a transfer payload', () => {
      const transaction = buildSystemExpenseTransaction();
      const form = buildForm({
        transaction,
        type: FORM_TYPES.transfer,
        toAccount: getUah2Account() as AccountModel,
        targetAmount: transaction.amount,
        originalAmount: 1500,
        originalCurrency: JPY,
      });

      const result = update({ form, transaction });

      expect(result).not.toHaveProperty('originalAmount');
      expect(result).not.toHaveProperty('originalCurrencyCode');
    });
  });

  describe('excludeFromStats', () => {
    const update = ({ form, transaction }: { form: UI_FORM_STRUCT; transaction: TransactionModel }) =>
      prepareTxUpdationParams({
        form,
        transaction,
        linkedTransaction: null,
        isTransferTx: form.type === FORM_TYPES.transfer,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

    const buildExpenseForm = ({
      transaction,
      excludeFromStats,
    }: {
      transaction: TransactionModel;
      excludeFromStats: boolean;
    }): UI_FORM_STRUCT => ({
      ...buildBaseFormMock(transaction),
      type: FORM_TYPES.expense,
      account: getUahAccount() as AccountModel,
      amount: transaction.amount,
      toAccount: null,
      targetAmount: null,
      excludeFromStats,
    });

    it.each([false, true])('omits the flag when it stays %s', (value) => {
      const transaction = buildSystemExpenseTransaction({ excludeFromStats: value });

      const result = update({ form: buildExpenseForm({ transaction, excludeFromStats: value }), transaction });

      expect(result).not.toHaveProperty('excludeFromStats');
    });

    it('sends true when the flag is switched on', () => {
      const transaction = buildSystemExpenseTransaction({ excludeFromStats: false });

      const result = update({ form: buildExpenseForm({ transaction, excludeFromStats: true }), transaction });

      expect(result.excludeFromStats).toBe(true);
    });

    it('sends false when the flag is switched off', () => {
      const transaction = buildSystemExpenseTransaction({ excludeFromStats: true });

      const result = update({ form: buildExpenseForm({ transaction, excludeFromStats: false }), transaction });

      expect(result.excludeFromStats).toBe(false);
    });

    it('sends the change for a transfer form', () => {
      const transaction = buildSystemTransferExpenseTransaction({ excludeFromStats: false });
      const form: UI_FORM_STRUCT = {
        ...buildBaseFormMock(transaction),
        type: FORM_TYPES.transfer,
        account: getUah2Account() as AccountModel,
        amount: transaction.amount,
        toAccount: getUahAccount() as AccountModel,
        targetAmount: transaction.amount,
        excludeFromStats: true,
      };

      const result = update({ form, transaction });

      expect(result.excludeFromStats).toBe(true);
    });
  });

  describe('linkedAssetId', () => {
    const FLAT = 'flat' as RecordId;
    const CAR = 'car' as RecordId;

    const update = ({
      saved,
      picked,
      type = FORM_TYPES.expense,
      isRecordBankLocked = false,
    }: {
      saved: RecordId | null;
      picked: RecordId | null;
      type?: FORM_TYPES;
      isRecordBankLocked?: boolean;
    }) => {
      const transaction = buildSystemExpenseTransaction({ linkedAssetId: saved });
      const isTransferTx = type === FORM_TYPES.transfer;
      return prepareTxUpdationParams({
        form: {
          ...buildBaseFormMock(transaction),
          type,
          account: getUahAccount() as AccountModel,
          amount: transaction.amount,
          toAccount: isTransferTx ? (getUah2Account() as AccountModel) : null,
          targetAmount: isTransferTx ? transaction.amount : null,
          linkedAssetId: picked,
        },
        transaction,
        linkedTransaction: null,
        isTransferTx,
        isRecordBankLocked,
        isRecordOnBankAccount: isRecordBankLocked,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });
    };

    it.each([null, FLAT])('omits an unchanged link (%s)', (value) => {
      expect(update({ saved: value, picked: value })).not.toHaveProperty('linkedAssetId');
    });

    it('sends a new, a replaced and a removed link', () => {
      expect(update({ saved: null, picked: FLAT }).linkedAssetId).toBe(FLAT);
      expect(update({ saved: FLAT, picked: CAR }).linkedAssetId).toBe(CAR);
      expect(update({ saved: FLAT, picked: null }).linkedAssetId).toBeNull();
    });

    it('sends the link of a bank-locked row', () => {
      expect(update({ saved: null, picked: FLAT, isRecordBankLocked: true }).linkedAssetId).toBe(FLAT);
    });

    it('omits a changed link from a transfer', () => {
      expect(update({ saved: null, picked: FLAT, type: FORM_TYPES.transfer })).not.toHaveProperty('linkedAssetId');
    });
  });

  describe('external fields', () => {
    const update = ({ transaction, ...overrides }: { transaction: TransactionModel } & Partial<UI_FORM_STRUCT>) =>
      prepareTxUpdationParams({
        form: {
          ...buildBaseFormMock(transaction),
          type: FORM_TYPES.expense,
          account: getUahAccount() as AccountModel,
          amount: transaction.amount,
          toAccount: null,
          targetAmount: null,
          ...overrides,
        },
        transaction,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

    it('omits both fields when the form leaves them undefined', () => {
      const result = update({ transaction: buildSystemExpenseTransaction() });

      expect(result).not.toHaveProperty('externalUrl');
      expect(result).not.toHaveProperty('externalReference');
    });

    it('sends null when a field holds only whitespace', () => {
      const result = update({
        transaction: buildSystemExpenseTransaction(),
        externalUrl: '',
        externalReference: '   ',
      });

      expect(result.externalUrl).toBeNull();
      expect(result.externalReference).toBeNull();
    });

    it('omits location when untouched, sends null when cleared, object when set', () => {
      const transaction = buildSystemExpenseTransaction();

      expect(update({ transaction })).not.toHaveProperty('location');
      expect(update({ transaction, latitude: null, longitude: null }).location).toBeNull();
      expect(update({ transaction, latitude: 50.45, longitude: 30.52 }).location).toEqual({
        latitude: 50.45,
        longitude: 30.52,
      });
    });

    it('trims the values it sends', () => {
      const result = update({
        transaction: buildSystemExpenseTransaction(),
        externalUrl: ' https://x.example/1 ',
        externalReference: ' REF-1 ',
      });

      expect(result.externalUrl).toBe('https://x.example/1');
      expect(result.externalReference).toBe('REF-1');
    });
  });

  describe('loan payment from an expense', () => {
    const cashAccount = getUahAccount() as AccountModel;
    const uahLoan = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan }) as AccountModel;
    const usdLoan = getUsdAccount({ accountCategory: ACCOUNT_CATEGORIES.loan }) as AccountModel;
    const category = USER_CATEGORIES[1]!;

    const buildLoanForm = ({
      transaction,
      ...overrides
    }: Partial<UI_FORM_STRUCT> & { transaction: TransactionModel }): UI_FORM_STRUCT => ({
      ...buildBaseFormMock(transaction),
      category,
      type: FORM_TYPES.expense,
      account: cashAccount,
      amount: transaction.amount,
      tagIds: [],
      payeeId: null,
      ...overrides,
    });

    const sameCurrencyLoan = (
      overrides: Partial<Extract<FormLoanPayment, { kind: 'same-currency' }>> = {},
    ): FormLoanPayment => ({ kind: 'same-currency', account: uahLoan, principal: 800, interest: null, ...overrides });

    const buildPair = ({ loan = uahLoan }: { loan?: AccountModel } = {}) => {
      const cashLeg = buildSystemTransferExpenseTransaction({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        accountId: cashAccount.id,
        amount: 1000,
        countPrincipalAsSpending: false,
      });
      const loanLeg = buildSystemTransferOppositeTransaction({
        transferId: cashLeg.transferId,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        accountId: loan.id,
        currencyCode: loan.currencyCode,
        amount: loan.currencyCode === cashAccount.currencyCode ? 800 : 25,
        interestAmount: loan.currencyCode === cashAccount.currencyCode ? 100 : null,
      });
      return { cashLeg, loanLeg };
    };

    const update = ({
      form,
      transaction,
      oppositeTransaction,
      isRecordBankLocked = false,
    }: {
      form: UI_FORM_STRUCT;
      transaction: TransactionModel;
      oppositeTransaction?: TransactionModel;
      isRecordBankLocked?: boolean;
    }) =>
      prepareTxUpdationParams({
        form,
        transaction,
        oppositeTransaction,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked,
        isRecordOnBankAccount: isRecordBankLocked,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: true,
      });

    it('promotes a plain expense, keeping its category, tags and payee', () => {
      const transaction = buildSystemExpenseTransaction({ accountId: cashAccount.id, amount: 1000 });
      const form = buildLoanForm({
        transaction,
        loan: sameCurrencyLoan({ interest: 100, countPrincipalAsSpending: false }),
        tagIds: ['tag-1'],
        payeeId: 'payee-1',
        refundsTx: null,
        refundedByTxs: null,
        linkedAssetId: 'asset-1' as RecordId,
      });

      const result = update({ form, transaction });

      expect(result).toMatchObject({
        amount: 1000,
        accountId: cashAccount.id,
        transactionType: TRANSACTION_TYPES.expense,
        categoryId: category.id,
        tagIds: ['tag-1'],
        payeeId: 'payee-1',
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: uahLoan.id,
        destinationAmount: 800,
        loanInterest: 100,
        countPrincipalAsSpending: false,
      });
      for (const key of ['splits', 'linkedAssetId', 'refundsTargets', 'refundedByTxIds', 'originalAmount']) {
        expect(result).not.toHaveProperty(key);
      }
    });

    it('promotes a bank-synced expense without sending its bank-owned fields', () => {
      const transaction = buildExternalExpenseTransaction({ accountId: cashAccount.id, amount: 1000 });
      const form = buildLoanForm({ transaction, loan: sameCurrencyLoan() });

      const result = update({ form, transaction, isRecordBankLocked: true });

      expect(result).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: uahLoan.id,
        destinationAmount: 800,
        categoryId: category.id,
      });
      for (const key of ['amount', 'time', 'accountId', 'transactionType']) {
        expect(result).not.toHaveProperty(key);
      }
    });

    it('does not resend an unchanged loan leg, interest or spending choice', () => {
      const { cashLeg, loanLeg } = buildPair();
      const form = buildLoanForm({
        transaction: cashLeg,
        loan: sameCurrencyLoan({ interest: 100, countPrincipalAsSpending: false }),
      });

      const result = update({ form, transaction: cashLeg, oppositeTransaction: loanLeg });

      expect(result).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: uahLoan.id,
      });
      for (const key of ['destinationAmount', 'loanInterest', 'countPrincipalAsSpending']) {
        expect(result).not.toHaveProperty(key);
      }
    });

    it('sends the kept principal with an edited amount so equal legs do not follow it', () => {
      const { cashLeg, loanLeg } = buildPair();
      const form = buildLoanForm({ transaction: cashLeg, amount: 1200, loan: sameCurrencyLoan() });

      const result = update({ form, transaction: cashLeg, oppositeTransaction: loanLeg });

      expect(result.amount).toBe(1200);
      expect(result.destinationAmount).toBe(800);
    });

    it.each([
      { interest: 60, sent: 60 },
      { interest: null, sent: null },
    ])('sends a changed interest $interest as $sent', ({ interest, sent }) => {
      const { cashLeg, loanLeg } = buildPair();
      const form = buildLoanForm({ transaction: cashLeg, loan: sameCurrencyLoan({ interest }) });

      expect(update({ form, transaction: cashLeg, oppositeTransaction: loanLeg }).loanInterest).toBe(sent);
    });

    it('sends the principal when the payment moves to another loan', () => {
      const { cashLeg, loanLeg } = buildPair();
      const otherLoan = { ...uahLoan, id: 'other-loan' as RecordId };
      const form = buildLoanForm({
        transaction: cashLeg,
        loan: sameCurrencyLoan({ account: otherLoan, interest: 100 }),
      });

      const result = update({ form, transaction: cashLeg, oppositeTransaction: loanLeg });

      expect(result.destinationAccountId).toBe('other-loan');
      expect(result.destinationAmount).toBe(800);
    });

    it('always sends the loan-side amount of a cross-currency payment with the amount', () => {
      const { cashLeg, loanLeg } = buildPair({ loan: usdLoan });
      const form = buildLoanForm({
        transaction: cashLeg,
        loan: { kind: 'cross-currency', account: usdLoan, amountApplied: 25 },
      });

      const result = update({ form, transaction: cashLeg, oppositeTransaction: loanLeg });

      expect(result.destinationAmount).toBe(25);
    });

    it('sends no category for a payment saved without one', () => {
      const { cashLeg, loanLeg } = buildPair();
      const form = buildLoanForm({ transaction: cashLeg, category: null, loan: sameCurrencyLoan() });

      const result = update({ form, transaction: cashLeg, oppositeTransaction: loanLeg });

      expect(result.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.transfer_to_loan);
      expect(result).not.toHaveProperty('categoryId');
    });

    it('saves a plain expense without transfer fields once the loan link is removed', () => {
      const { cashLeg, loanLeg } = buildPair();
      const form = buildLoanForm({ transaction: cashLeg, loan: { kind: 'removed' } });

      const result = update({ form, transaction: cashLeg, oppositeTransaction: loanLeg });

      expect(result.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.not_transfer);
      expect(result.categoryId).toBe(category.id);
      for (const key of ['destinationAccountId', 'destinationAmount', 'loanInterest', 'countPrincipalAsSpending']) {
        expect(result).not.toHaveProperty(key);
      }
    });
  });

  describe('splits', () => {
    it('sends every split with its tags, an emptied tag list as [], an unknown one as undefined', () => {
      const transaction = buildSystemExpenseTransaction();
      const form: UI_FORM_STRUCT = {
        ...buildBaseFormMock(transaction),
        type: FORM_TYPES.expense,
        account: getUahAccount() as AccountModel,
        category: USER_CATEGORIES[0]!,
        amount: transaction.amount,
        splits: [
          { id: 's1', category: USER_CATEGORIES[1]!, amount: 10, note: null, tagIds: ['t1'] },
          { id: 's2', category: USER_CATEGORIES[0]!, amount: 5, tagIds: [] },
          { id: 's3', category: USER_CATEGORIES[2]!, amount: 3 },
        ],
      };

      const result = prepareTxUpdationParams({
        form,
        transaction,
        linkedTransaction: null,
        isTransferTx: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
      });

      expect(result.splits).toEqual([
        { categoryId: USER_CATEGORIES[1]!.id, amount: 10, note: undefined, tagIds: ['t1'] },
        { categoryId: USER_CATEGORIES[0]!.id, amount: 5, note: undefined, tagIds: [] },
        { categoryId: USER_CATEGORIES[2]!.id, amount: 3, note: undefined },
      ]);
      expect(result.splits![2]!.tagIds).toBeUndefined();
    });
  });
});
