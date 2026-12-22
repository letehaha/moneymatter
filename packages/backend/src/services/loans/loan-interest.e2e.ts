import { API_ERROR_CODES, TRANSACTION_TRANSFER_NATURE, type RecordId } from '@bt/shared/types';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import type Transactions from '@models/transactions.model';
import * as helpers from '@tests/helpers';

const extractError = (response: unknown) =>
  (response as helpers.CustomResponse<unknown>).body.response as unknown as { code: string; message: string };

const interestExceedsPaymentMessage = () => t({ key: 'transactions.loanInterestExceedsPayment', locale: 'en' });
const interestCrossCurrencyMessage = () => t({ key: 'transactions.loanInterestCrossCurrency', locale: 'en' });
const notLoanPaymentMessage = () => t({ key: 'transactions.loanInterestNotLoanPayment', locale: 'en' });

const createLoan = ({ currencyCode = global.BASE_CURRENCY_CODE }: { currencyCode?: string } = {}) =>
  helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({ initialBalance: 1_000, originalPrincipal: 1_000, currencyCode }),
    raw: true,
  });

const paymentPayload = (params: { accountId: string; loanId: string; principal?: number; loanInterest?: number }) =>
  helpers.buildLoanPaymentPayload({ amount: 300, principal: 200, ...params });

/** Pays 300 into a new loan in the base currency: 200 principal and `loanInterest`. */
const payWithInterest = async ({ loanInterest = 40 }: { loanInterest?: number } = {}) => {
  const loan = await createLoan();
  const account = await helpers.createAccount({ raw: true });
  const { cashLeg, loanLeg } = await helpers.payLoan({
    accountId: account.id,
    loanId: loan.id,
    amount: 300,
    principal: 200,
    loanInterest,
  });
  return { loan, account, cashLeg, loanLeg };
};

const readInterest = async ({ id }: { id: string }) =>
  (await helpers.getTransactionById({ id, raw: true }))!.interestAmount;

describe('Interest on a loan payment', () => {
  it('stores the interest on the loan leg only, leaving the balance moved by the principal', async () => {
    const { loan, cashLeg, loanLeg } = await payWithInterest();

    expect(loanLeg.interestAmount).toBe(40);
    expect(cashLeg.interestAmount).toBeNull();
    expect(loanLeg.amount).toBe(200);
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).currentBalance).toBe(-800);
  });

  it('accepts principal plus interest equal to the payment and zero interest, and rounds to the loan currency', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });

    const [full] = await helpers.createTransaction({
      payload: paymentPayload({ accountId: account.id, loanId: loan.id, loanInterest: 100 }),
      raw: true,
    });
    const [zero] = await helpers.createTransaction({
      payload: paymentPayload({ accountId: account.id, loanId: loan.id, loanInterest: 0 }),
      raw: true,
    });
    const [rounded] = await helpers.createTransaction({
      payload: paymentPayload({ accountId: account.id, loanId: loan.id, loanInterest: 12.345 }),
      raw: true,
    });

    const loanLegs = await helpers.getTransactions({ accountIds: [loan.id], raw: true });
    const interestOf = (cashLegId: string) =>
      loanLegs.find((leg) => leg.transferId === [full, zero, rounded].find((tx) => tx!.id === cashLegId)!.transferId)!
        .interestAmount;
    expect(interestOf(full!.id)).toBe(100);
    expect(interestOf(zero!.id)).toBe(0);
    expect(interestOf(rounded!.id)).toBe(12.35);
  });

  it('refuses principal plus interest above the payment, a negative interest and interest off a same-currency loan payment', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });
    const usdLoan = await createLoan({ currencyCode: 'USD' });
    const otherAccount = await helpers.createAccount({ raw: true });

    const tooMuch = await helpers.createTransaction({
      payload: paymentPayload({ accountId: account.id, loanId: loan.id, loanInterest: 100.01 }),
    });
    expect(tooMuch.statusCode).toBe(422);
    expect(extractError(tooMuch)).toMatchObject({
      code: API_ERROR_CODES.validationError,
      message: interestExceedsPaymentMessage(),
    });

    const negative = await helpers.createTransaction({
      payload: paymentPayload({ accountId: account.id, loanId: loan.id, loanInterest: -1 }),
    });
    expect(negative.statusCode).toBe(422);

    const crossCurrency = await helpers.createTransaction({
      payload: paymentPayload({ accountId: account.id, loanId: usdLoan.id, principal: 50, loanInterest: 10 }),
    });
    expect(crossCurrency.statusCode).toBe(422);
    expect(extractError(crossCurrency).message).toBe(interestCrossCurrencyMessage());

    const plainTransfer = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({ accountId: account.id, amount: 100 }),
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        destinationAmount: 100,
        destinationAccountId: otherAccount.id,
        loanInterest: 10,
      },
    });
    expect(plainTransfer.statusCode).toBe(422);
    expect(extractError(plainTransfer).message).toBe(notLoanPaymentMessage());

    expect(await helpers.getTransactions({ accountIds: [account.id], raw: true })).toHaveLength(0);
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).currentBalance).toBe(-1_000);
  });

  it('refuses interest on a transaction that is not a loan payment, and ignores a null on update', async () => {
    const account = await helpers.createAccount({ raw: true });

    const plainExpense = await helpers.createTransaction({
      payload: { ...helpers.buildTransactionPayload({ accountId: account.id, amount: 100 }), loanInterest: 10 },
    });
    expect(plainExpense.statusCode).toBe(422);
    expect(extractError(plainExpense).message).toBe(notLoanPaymentMessage());
    expect(extractError(plainExpense).message).not.toBe(interestCrossCurrencyMessage());

    const expense = await helpers.createExpense({ accountId: account.id, amount: 100 });
    const update = await helpers.updateTransaction({ id: expense!.id, payload: { loanInterest: 10 } });
    expect(update.statusCode).toBe(422);
    expect(extractError(update).message).toBe(notLoanPaymentMessage());

    const cleared = await helpers.updateTransaction({ id: expense!.id, payload: { loanInterest: null } });
    expect(cleared.statusCode).toBe(200);
  });

  it('keeps the interest on edits that omit it, refuses an amount below principal plus interest, and changes or clears it when sent', async () => {
    const { loan, cashLeg, loanLeg } = await payWithInterest();
    const payee = await helpers.createPayee({ payload: { name: 'Bank' }, raw: true });

    // The expense form keeps the loan and leaves the unchanged loan leg out of the payload.
    const payeeEdit = await helpers.updateTransaction({
      id: cashLeg.id,
      payload: {
        amount: 300,
        payeeId: payee.id as RecordId,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: loan.id as RecordId,
      },
    });
    expect(payeeEdit.statusCode).toBe(200);
    expect((await helpers.getTransactionById({ id: cashLeg.id, raw: true }))!.payeeId).toBe(payee.id);
    expect(await helpers.getTransactionById({ id: loanLeg.id, raw: true })).toMatchObject({
      amount: 200,
      interestAmount: 40,
    });
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).currentBalance).toBe(-800);

    await helpers.updateTransaction({ id: cashLeg.id, payload: { note: 'March' }, raw: true });
    await helpers.updateTransaction({ id: cashLeg.id, payload: { amount: 350 }, raw: true });
    expect(await readInterest({ id: loanLeg.id })).toBe(40);

    const belowParts = await helpers.updateTransaction({ id: cashLeg.id, payload: { amount: 230 } });
    expect(belowParts.statusCode).toBe(422);
    expect(extractError(belowParts).message).toBe(interestExceedsPaymentMessage());

    const tooMuch = await helpers.updateTransaction({ id: cashLeg.id, payload: { loanInterest: 150.01 } });
    expect(tooMuch.statusCode).toBe(422);
    const negative = await helpers.updateTransaction({ id: cashLeg.id, payload: { loanInterest: -1 } });
    expect(negative.statusCode).toBe(422);
    expect(await readInterest({ id: loanLeg.id })).toBe(40);

    await helpers.updateTransaction({ id: cashLeg.id, payload: { loanInterest: 55.5 }, raw: true });
    expect(await readInterest({ id: loanLeg.id })).toBe(55.5);

    await helpers.updateTransaction({ id: cashLeg.id, payload: { loanInterest: null }, raw: true });
    expect(await readInterest({ id: loanLeg.id })).toBeNull();
  });

  it('clears the interest when the payment moves to a loan in another currency, and refuses interest sent with that move', async () => {
    const { cashLeg, loanLeg } = await payWithInterest();
    const usdLoan = await createLoan({ currencyCode: 'USD' });

    const withInterest = await helpers.updateTransaction({
      id: cashLeg.id,
      payload: { destinationAccountId: usdLoan.id as RecordId, destinationAmount: 50, loanInterest: 10 },
    });
    expect(withInterest.statusCode).toBe(422);
    expect(extractError(withInterest).message).toBe(interestCrossCurrencyMessage());
    expect(await readInterest({ id: loanLeg.id })).toBe(40);

    await helpers.updateTransaction({
      id: cashLeg.id,
      payload: { destinationAccountId: usdLoan.id as RecordId, destinationAmount: 50 },
      raw: true,
    });
    expect(await readInterest({ id: loanLeg.id })).toBeNull();
  });

  it('drops the interest with the loan leg on unlink, so a re-link starts without one', async () => {
    const { loan, cashLeg } = await payWithInterest();

    await helpers.unlinkLoanPayment({ id: loan.id, transactionId: cashLeg.id, raw: true });
    expect(await helpers.getTransactions({ accountIds: [loan.id], raw: true })).toHaveLength(0);

    await helpers.linkLoanPayments({
      id: loan.id,
      transactionIds: [cashLeg.id],
      principals: { [cashLeg.id]: 200 },
      raw: true,
    });
    const [relinkedLoanLeg] = await helpers.getTransactions({ accountIds: [loan.id], raw: true });
    expect(relinkedLoanLeg!.interestAmount).toBeNull();
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).paymentsSummary).toMatchObject({
      interestPaid: 0,
      unsplitPaid: 100,
    });
  });
});

describe('POST /loans/:id/link-payments with interests', () => {
  it('stores each row interest on its loan leg, and without a principal pays the amount minus the interest', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });
    const [split, noPrincipal, interestOnly, plain] = await Promise.all([
      helpers.createExpense({ accountId: account.id, amount: 300 }),
      helpers.createExpense({ accountId: account.id, amount: 100 }),
      helpers.createExpense({ accountId: account.id, amount: 100 }),
      helpers.createExpense({ accountId: account.id, amount: 100 }),
    ]);

    await helpers.linkLoanPayments({
      id: loan.id,
      transactionIds: [split!.id, noPrincipal!.id, interestOnly!.id, plain!.id],
      principals: { [split!.id]: 200 },
      interests: { [split!.id]: 40, [noPrincipal!.id]: 0, [interestOnly!.id]: 30 },
      raw: true,
    });

    const loanLegs = await helpers.getTransactions({ accountIds: [loan.id], raw: true });
    const cashLegs = await helpers.getTransactions({ accountIds: [account.id], raw: true });
    const loanLegOf = (cashLegId: string) =>
      loanLegs.find((leg) => leg.transferId === cashLegs.find((tx) => tx.id === cashLegId)!.transferId)!;
    expect(loanLegOf(split!.id)).toMatchObject({ amount: 200, interestAmount: 40 });
    expect(loanLegOf(noPrincipal!.id)).toMatchObject({ amount: 100, interestAmount: 0 });
    expect(loanLegOf(interestOnly!.id)).toMatchObject({ amount: 70, interestAmount: 30 });
    expect(loanLegOf(plain!.id)).toMatchObject({ amount: 100, interestAmount: null });
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).paymentsSummary).toEqual({
      totalPaid: 600,
      principalPaid: 470,
      interestPaid: 70,
      unsplitPaid: 0,
    });
  });

  it('refuses the batch for interest above the row, a negative interest, on a cross-currency row, or on a row outside the selection, and links a whole-row interest as an interest-only payment', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });
    const usdAccount = (await helpers.createAccountWithNewCurrency({ currency: 'USD' })).account;
    const [tx, other] = await Promise.all([
      helpers.createExpense({ accountId: account.id, amount: 300 }),
      helpers.createExpense({ accountId: account.id, amount: 100 }),
    ]);
    const usdTx = await helpers.createExpense({ accountId: usdAccount.id, amount: 80 });

    const tooMuch = await helpers.linkLoanPayments({
      id: loan.id,
      transactionIds: [tx!.id],
      principals: { [tx!.id]: 200 },
      interests: { [tx!.id]: 100.01 },
    });
    expect(tooMuch.statusCode).toBe(422);
    expect(extractError(tooMuch).message).toBe(interestExceedsPaymentMessage());

    const negative = await helpers.linkLoanPayments({
      id: loan.id,
      transactionIds: [tx!.id],
      interests: { [tx!.id]: -1 },
    });
    expect(negative.statusCode).toBe(422);

    const crossCurrency = await helpers.linkLoanPayments({
      id: loan.id,
      transactionIds: [usdTx!.id],
      interests: { [usdTx!.id]: 10 },
    });
    expect(crossCurrency.statusCode).toBe(422);
    expect(extractError(crossCurrency).message).toBe(interestCrossCurrencyMessage());

    const outside = await helpers.linkLoanPayments({
      id: loan.id,
      transactionIds: [tx!.id],
      interests: { [other!.id]: 10 },
    });
    expect(outside.statusCode).toBe(422);

    expect(await helpers.getTransactions({ accountIds: [loan.id], raw: true })).toHaveLength(0);

    await helpers.linkLoanPayments({
      id: loan.id,
      transactionIds: [tx!.id],
      interests: { [tx!.id]: 300 },
      raw: true,
    });
    const [interestOnlyLeg] = await helpers.getTransactions({ accountIds: [loan.id], raw: true });
    expect(interestOnlyLeg).toMatchObject({ amount: 0, interestAmount: 300 });
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).currentBalance).toBe(-1_000);
  });
});

const promoteToLoanPayment = async ({ id, loanId }: { id: string; loanId: string }) => {
  const response = await helpers.updateTransaction({
    id: id as RecordId,
    payload: {
      transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      destinationAccountId: loanId as RecordId,
      destinationAmount: 200,
      loanInterest: 40,
    },
  });
  expect(response.statusCode).toBe(200);
  const [baseTx, loanLeg] = helpers.extractResponse(response as unknown as helpers.CustomResponse<unknown>) as [
    Transactions,
    Transactions?,
  ];
  return { baseTx, loanLeg: loanLeg! };
};

describe('Turning an expense into a loan payment with one update', () => {
  it('pairs a bank-synced or manual expense with the loan, keeping its category and storing the interest, and refuses a manual promotion without a principal', async () => {
    const { account, transactions } = await helpers.monobank.mockTransactions({ transactions: [{ amount: -30_000 }] });
    const bankExpense = transactions.find((tx) => tx.accountId === account.id);
    expect(bankExpense).toBeDefined();
    const category = await helpers.addCustomCategory({ name: 'Mortgage', color: '#123456', raw: true });
    await helpers.updateTransaction({
      id: bankExpense!.id as RecordId,
      payload: { categoryId: category.id as RecordId },
      raw: true,
    });
    const loan = await createLoan({ currencyCode: account.currencyCode });

    const { baseTx, loanLeg } = await promoteToLoanPayment({ id: bankExpense!.id, loanId: loan.id });

    expect(baseTx).toMatchObject({
      id: bankExpense!.id,
      amount: 300,
      categoryId: category.id,
      transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      interestAmount: null,
    });
    expect(loanLeg).toMatchObject({
      accountId: loan.id,
      amount: 200,
      transferId: baseTx.transferId,
      interestAmount: 40,
    });
    expect((await helpers.getTransactionById({ id: bankExpense!.id, raw: true }))!.categoryId).toBe(category.id);
    expect(await readInterest({ id: loanLeg.id })).toBe(40);
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).currentBalance).toBe(-800);

    // A bank-locked row is edited without amount or time; the loan leg stays out of the payload.
    const payee = await helpers.createPayee({ payload: { name: 'Bank' }, raw: true });
    const payeeEdit = await helpers.updateTransaction({
      id: bankExpense!.id as RecordId,
      payload: {
        note: 'Mortgage',
        payeeId: payee.id as RecordId,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: loan.id as RecordId,
      },
    });
    expect(payeeEdit.statusCode).toBe(200);
    expect((await helpers.getTransactionById({ id: bankExpense!.id, raw: true }))!.payeeId).toBe(payee.id);
    expect(await helpers.getTransactionById({ id: loanLeg.id, raw: true })).toMatchObject({
      amount: 200,
      interestAmount: 40,
    });
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).currentBalance).toBe(-800);

    const manualLoan = await createLoan();
    const manualAccount = await helpers.createAccount({ raw: true });
    const [expense] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: manualAccount.id,
        amount: 300,
        categoryId: category.id as RecordId,
      }),
      raw: true,
    });

    const withoutPrincipal = await helpers.updateTransaction({
      id: expense!.id as RecordId,
      payload: {
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAccountId: manualLoan.id as RecordId,
      },
    });
    expect(withoutPrincipal.statusCode).toBe(422);
    expect(extractError(withoutPrincipal).message).toBe(t({ key: 'transactions.missingRequiredFields', locale: 'en' }));
    expect((await helpers.getLoanById({ id: manualLoan.id, raw: true })).currentBalance).toBe(-1_000);
    expect(await helpers.getTransactionById({ id: expense!.id, raw: true })).toMatchObject({
      transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      transferId: null,
    });

    const manual = await promoteToLoanPayment({ id: expense!.id, loanId: manualLoan.id });

    expect(manual.baseTx).toMatchObject({ categoryId: category.id, interestAmount: null });
    expect((await helpers.getTransactionById({ id: expense!.id, raw: true }))!.categoryId).toBe(category.id);
    expect(manual.loanLeg).toMatchObject({ accountId: manualLoan.id, amount: 200, interestAmount: 40 });
    expect(await readInterest({ id: manual.loanLeg.id })).toBe(40);
    expect((await helpers.getLoanById({ id: manualLoan.id, raw: true })).currentBalance).toBe(-800);
  });
});
