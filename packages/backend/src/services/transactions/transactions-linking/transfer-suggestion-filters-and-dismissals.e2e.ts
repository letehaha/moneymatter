import { type RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { startOfDay, subDays } from 'date-fns';

const today = startOfDay(new Date());
const todayISO = today.toISOString();
const thirtyDaysAgo = subDays(today, 30).toISOString();

const createTx = async ({
  accountId,
  amount,
  transactionType,
  daysAgo = 0,
}: {
  accountId: RecordId;
  amount: number;
  transactionType: TRANSACTION_TYPES;
  daysAgo?: number;
}) => {
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId,
      amount,
      transactionType,
      time: subDays(today, daysAgo).toISOString(),
    }),
    raw: true,
  });
  return tx;
};

const createPair = async ({
  expenseAccountId,
  incomeAccountId,
  amount,
}: {
  expenseAccountId: RecordId;
  incomeAccountId: RecordId;
  amount: number;
}) => ({
  expense: await createTx({ accountId: expenseAccountId, amount, transactionType: TRANSACTION_TYPES.expense }),
  income: await createTx({ accountId: incomeAccountId, amount, transactionType: TRANSACTION_TYPES.income }),
});

const scan = (params: { minConfidence?: number; limit?: number; offset?: number } = {}) =>
  helpers.bulkScanTransferRecommendations({ from: thirtyDaysAgo, to: todayISO, ...params, raw: true });

describe('Transfer scan score filter', () => {
  it('counts expenses per score floor and leaves out matches below minConfidence', async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });

    // Scores: exact = 100, close = 88 (2% off, 1 day), loose = 69 (5% off, 3 days)
    const exact = await createPair({ expenseAccountId: accountA.id, incomeAccountId: accountB.id, amount: 500 });
    const closeExpense = await createTx({
      accountId: accountA.id,
      amount: 2000,
      transactionType: TRANSACTION_TYPES.expense,
    });
    await createTx({ accountId: accountB.id, amount: 2040, transactionType: TRANSACTION_TYPES.income, daysAgo: 1 });
    const looseExpense = await createTx({
      accountId: accountA.id,
      amount: 1000,
      transactionType: TRANSACTION_TYPES.expense,
    });
    await createTx({ accountId: accountB.id, amount: 1050, transactionType: TRANSACTION_TYPES.income, daysAgo: 3 });

    const all = await scan();
    expect(all.total).toBe(3);
    expect(all.counts).toEqual({ all: 3, high: 2, exact: 1 });
    expect(all.exactPairs).toEqual([{ expenseId: exact.expense.id, incomeId: exact.income.id }]);

    const high = await scan({ minConfidence: 75 });
    expect(high.total).toBe(2);
    expect(high.items.map((item) => item.expense.id).toSorted()).toEqual(
      [exact.expense.id, closeExpense.id].toSorted(),
    );
    expect(high.items.every((item) => item.matches.every((match) => match.confidence >= 75))).toBe(true);
    expect(high.counts).toEqual(all.counts);
    expect(high.items.some((item) => item.expense.id === looseExpense.id)).toBe(false);

    const onlyExact = await scan({ minConfidence: 100 });
    expect(onlyExact.total).toBe(1);
    expect(onlyExact.items[0]!.expense.id).toBe(exact.expense.id);

    const highSecondPage = await scan({ minConfidence: 75, limit: 1, offset: 1 });
    expect(highSecondPage.total).toBe(2);
    expect(highSecondPage.items).toHaveLength(1);
    expect([exact.expense.id, closeExpense.id]).toContain(highSecondPage.items[0]!.expense.id);
    expect(highSecondPage.counts).toEqual({ all: 3, high: 2, exact: 1 });

    const highPastEnd = await scan({ minConfidence: 75, limit: 1, offset: 2 });
    expect(highPastEnd.total).toBe(2);
    expect(highPastEnd.items).toEqual([]);
  }, 30_000);

  it('leaves 100% pairs out of exactPairs when an expense or an income has more than one', async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });
    const accountC = await helpers.createAccount({ raw: true });

    // One income that is the exact match of two expenses
    await createTx({ accountId: accountA.id, amount: 300, transactionType: TRANSACTION_TYPES.expense });
    await createTx({ accountId: accountC.id, amount: 300, transactionType: TRANSACTION_TYPES.expense });
    await createTx({ accountId: accountB.id, amount: 300, transactionType: TRANSACTION_TYPES.income });

    // One expense with two exact incomes
    await createTx({ accountId: accountA.id, amount: 700, transactionType: TRANSACTION_TYPES.expense });
    await createTx({ accountId: accountB.id, amount: 700, transactionType: TRANSACTION_TYPES.income });
    await createTx({ accountId: accountC.id, amount: 700, transactionType: TRANSACTION_TYPES.income });

    const response = await scan();

    expect(response.counts.exact).toBe(3);
    expect(response.exactPairs).toEqual([]);
  });

  it('returns zero counts and no pairs when nothing matches', async () => {
    const response = await scan({ minConfidence: 100 });

    expect(response).toEqual({ total: 0, items: [], counts: { all: 0, high: 0, exact: 0 }, exactPairs: [] });
  });

  it('rejects a minConfidence outside 0 to 100', async () => {
    const response = await helpers.bulkScanTransferRecommendations({
      from: thirtyDaysAgo,
      to: todayISO,
      minConfidence: 101,
    });

    expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
  });
});

describe('Rejected transfer suggestions', () => {
  it('lists rejected pairs newest first with both transactions and their score', async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });
    const first = await createPair({ expenseAccountId: accountA.id, incomeAccountId: accountB.id, amount: 100 });
    const second = await createPair({ expenseAccountId: accountA.id, incomeAccountId: accountB.id, amount: 900 });

    for (const pair of [first, second]) {
      await helpers.dismissTransferSuggestion({
        expenseTransactionId: pair.expense.id,
        incomeTransactionId: pair.income.id,
      });
    }

    const response = await helpers.listTransferSuggestionDismissals({ raw: true });

    expect(response.total).toBe(2);
    expect(response.items.map((item) => [item.expense.id, item.income.id])).toEqual([
      [second.expense.id, second.income.id],
      [first.expense.id, first.income.id],
    ]);
    expect(response.items[0]!.confidence).toBe(100);
    expect(new Date(response.items[0]!.dismissedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(response.items[1]!.dismissedAt).getTime(),
    );
  });

  it('pages the list with limit and offset', async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });
    for (const amount of [100, 400, 900]) {
      const pair = await createPair({ expenseAccountId: accountA.id, incomeAccountId: accountB.id, amount });
      await helpers.dismissTransferSuggestion({
        expenseTransactionId: pair.expense.id,
        incomeTransactionId: pair.income.id,
      });
    }

    const firstPage = await helpers.listTransferSuggestionDismissals({ limit: 2, raw: true });
    const secondPage = await helpers.listTransferSuggestionDismissals({ limit: 2, offset: 2, raw: true });

    expect(firstPage.total).toBe(3);
    expect(firstPage.items).toHaveLength(2);
    expect(secondPage.items).toHaveLength(1);
  });

  it('returns an empty list when nothing was rejected', async () => {
    const response = await helpers.listTransferSuggestionDismissals({ raw: true });

    expect(response).toEqual({ total: 0, items: [] });
  });

  it('leaves out a rejected pair once one of its legs is linked as a transfer', async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });
    const accountC = await helpers.createAccount({ raw: true });
    const pair = await createPair({ expenseAccountId: accountA.id, incomeAccountId: accountB.id, amount: 250 });
    const otherIncome = await createTx({
      accountId: accountC.id,
      amount: 250,
      transactionType: TRANSACTION_TYPES.income,
    });

    await helpers.dismissTransferSuggestion({
      expenseTransactionId: pair.expense.id,
      incomeTransactionId: pair.income.id,
    });
    await helpers.linkTransactions({ payload: { ids: [[pair.expense.id, otherIncome.id]] }, raw: true });

    const response = await helpers.listTransferSuggestionDismissals({ raw: true });

    expect(response).toEqual({ total: 0, items: [] });
  });

  it('restores a rejected pair so the scan offers it again', async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });
    const pair = await createPair({ expenseAccountId: accountA.id, incomeAccountId: accountB.id, amount: 600 });
    const ids = { expenseTransactionId: pair.expense.id, incomeTransactionId: pair.income.id };

    await helpers.dismissTransferSuggestion(ids);
    expect((await scan()).total).toBe(0);

    const response = await helpers.restoreTransferSuggestion(ids);
    expect(response.statusCode).toBe(204);

    expect((await helpers.listTransferSuggestionDismissals({ raw: true })).total).toBe(0);
    const rescan = await scan();
    expect(rescan.items[0]!.matches[0]!.transaction.id).toBe(pair.income.id);

    // Restoring again is harmless
    expect((await helpers.restoreTransferSuggestion(ids)).statusCode).toBe(204);
  });

  it("keeps each user's rejections to that user", async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });
    const pair = await createPair({ expenseAccountId: accountA.id, incomeAccountId: accountB.id, amount: 350 });
    const ids = { expenseTransactionId: pair.expense.id, incomeTransactionId: pair.income.id };
    await helpers.dismissTransferSuggestion(ids);

    const otherUser = await helpers.provisionSecondUserWithBaseCurrency();
    const { otherList, otherRestore } = await helpers.asUser({
      cookies: otherUser.cookies,
      fn: async () => ({
        otherList: await helpers.listTransferSuggestionDismissals({ raw: true }),
        otherRestore: await helpers.restoreTransferSuggestion(ids),
      }),
    });

    expect(otherList).toEqual({ total: 0, items: [] });
    expect(otherRestore.statusCode).toBe(204);

    const ownList = await helpers.listTransferSuggestionDismissals({ raw: true });
    expect(ownList.total).toBe(1);
    expect(ownList.items.map((item) => [item.expense.id, item.income.id])).toEqual([[pair.expense.id, pair.income.id]]);
  });

  it('rejects invalid ids and an oversized page', async () => {
    const restore = await helpers.restoreTransferSuggestion({
      expenseTransactionId: 'nope',
      incomeTransactionId: 'nope',
    });
    const list = await helpers.listTransferSuggestionDismissals({ limit: 51 });

    expect(restore.statusCode).toBe(ERROR_CODES.ValidationError);
    expect(list.statusCode).toBe(ERROR_CODES.ValidationError);
  });
});
