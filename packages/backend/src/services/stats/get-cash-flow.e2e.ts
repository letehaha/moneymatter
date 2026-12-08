import {
  type GetCashFlowResponse,
  RESOURCE_TYPES,
  type RecordId,
  SHARE_PERMISSIONS,
  TRANSACTIONS_WRITE_SCOPES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

const uniqueName = (prefix: string): string => `${prefix}-${generateRandomRecordId()}`;

/**
 * CRIT7 — GET /stats/cash-flow
 *
 * Regression: User B creates tx on User A's shared account using User A's category.
 * When User B fetches cash-flow, categoryId must resolve to User A's category name/color
 * (not fall back to "Unknown") because getCashFlow now uses getAccessibleCategoryOwnerIds
 * to build the category map.
 */

async function provisionRecipient() {
  const handle = await helpers.signUpSecondUser();
  await helpers.asUser({
    cookies: handle.cookies,
    fn: async () => {
      const res = await helpers.setBaseCurrencyForActiveUser({ currencyCode: global.BASE_CURRENCY.code });
      if (res.statusCode !== 200) {
        throw new Error(`Failed to set base currency: ${res.statusCode} ${JSON.stringify(res.body)}`);
      }
    },
  });
  return handle;
}

/** Fixed date range that spans a single monthly bucket. */
const RANGE = {
  from: '2025-01-01',
  to: '2025-01-31',
  granularity: 'monthly' as const,
};

const TX_TIME = '2025-01-15T12:00:00.000Z';

describe('GET /stats/cash-flow', () => {
  it('single-user happy path: own transactions reflected in cash flow', async () => {
    const account = await helpers.createAccount({ raw: true });

    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 50,
          transactionType: TRANSACTION_TYPES.expense,
        }),
        time: TX_TIME,
      },
      raw: true,
    });
    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.income,
        }),
        time: TX_TIME,
      },
      raw: true,
    });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    expect(result.periods).toHaveLength(1);
    const period = result.periods[0]!;
    // amounts are serialized as decimals
    expect(period.expenses).toBe(50);
    expect(period.income).toBe(100);
    expect(period.netFlow).toBe(50);
    expect(result.totals.income).toBe(100);
    expect(result.totals.expenses).toBe(50);
  });

  it('returns empty cash flow when caller has no transactions in the range', async () => {
    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    expect(result.periods).toHaveLength(1);
    const period = result.periods[0]!;
    expect(period.income).toBe(0);
    expect(period.expenses).toBe(0);
    expect(result.totals.income).toBe(0);
    expect(result.totals.expenses).toBe(0);
  });

  it('rejects an inverted range and a malformed / non-real date with 422', async () => {
    const inverted = await helpers.getCashFlow({
      from: '2025-01-31',
      to: '2025-01-01',
      granularity: 'monthly',
    });

    expect(inverted.statusCode).toBe(422);

    const malformed = await helpers.getCashFlow({
      // Month 13 / day 45 is not a real calendar date.
      from: '2025-13-45',
      to: '2025-01-31',
      granularity: 'monthly',
    });

    expect(malformed.statusCode).toBe(422);
  });

  it('shared-account regression: recipient tx using owner category resolves correctly (no "Unknown" leak)', async () => {
    // Arrange: owner creates account + category
    const ownerAccount = await helpers.createAccount({ raw: true });
    const ownerCategory = await helpers.addCustomCategory({
      name: 'Owner Groceries',
      color: '#AABBCC',
      raw: true,
    });

    // Owner creates a tx on their own account using their own category
    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: ownerAccount.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: ownerCategory.id,
        }),
        time: TX_TIME,
      },
      raw: true,
    });

    // Share account with recipient (write/all so recipient can create txs)
    const recipient = await provisionRecipient();
    const invitation = await helpers.createShareInvitation({
      inviteeEmail: recipient.email,
      resourceType: RESOURCE_TYPES.account,
      resourceId: ownerAccount.id,
      permission: SHARE_PERMISSIONS.write,
      policy: { transactionsWriteScope: TRANSACTIONS_WRITE_SCOPES.all },
      raw: true,
    });
    await helpers.asUser({
      cookies: recipient.cookies,
      fn: () => helpers.acceptShareInvitation({ token: invitation.token, raw: true }),
    });

    // Recipient creates tx on owner's account using owner's category
    await helpers.asUser({
      cookies: recipient.cookies,
      fn: () =>
        helpers.createTransaction({
          payload: {
            ...helpers.buildTransactionPayload({
              accountId: ownerAccount.id,
              amount: 20,
              transactionType: TRANSACTION_TYPES.expense,
              categoryId: ownerCategory.id,
            }),
            time: TX_TIME,
          },
          raw: true,
        }),
    });

    // Act: recipient fetches cash-flow
    const result = await helpers.asUser({
      cookies: recipient.cookies,
      fn: () => helpers.getCashFlow({ ...RANGE, raw: true }),
    });

    // Assert: the report covers the whole shared account, not just the caller's own rows.
    expect(result.periods).toHaveLength(1);
    const period = result.periods[0]!;
    expect(period.expenses).toBe(50); // owner's $30 + recipient's $20

    // The category breakdown must resolve to the owner's category — NOT "Unknown"
    expect(period.categories).toBeDefined();
    const categoryEntry = period.categories!.find((c) => c.categoryId === ownerCategory.id);
    expect(categoryEntry).toBeDefined();
    expect(categoryEntry!.name).toBe('Owner Groceries');
    expect(categoryEntry!.name).not.toBe('Unknown');
    expect(categoryEntry!.color).toBe('#AABBCC');
  });

  describe('stored timezone day boundaries', () => {
    const TWO_MONTHS = { from: '2025-01-01', to: '2025-02-28', granularity: 'monthly' as const };

    const addExpense = async ({ time }: { time: string }) => {
      const account = await helpers.createAccount({ raw: true });
      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 10,
            transactionType: TRANSACTION_TYPES.expense,
          }),
          time: new Date(time).toISOString(),
        },
        raw: true,
      });
    };

    const expensesPerPeriod = async ({ range, timezone }: { range: typeof RANGE; timezone?: string }) => {
      await helpers.patchUserSettings({ patch: { timezone: timezone ?? 'UTC' } });
      const result = await helpers.getCashFlow({ ...range, raw: true });
      return result.periods.map((period) => period.expenses);
    };

    it('counts an expense on the local 1st in the month starting that day', async () => {
      await addExpense({ time: '2025-02-01T02:22:00+03:00' });

      expect(await expensesPerPeriod({ range: TWO_MONTHS, timezone: 'Europe/Istanbul' })).toEqual([0, 10]);
      expect(
        await expensesPerPeriod({
          range: { from: '2025-02-01', to: '2025-02-28', granularity: 'monthly' },
          timezone: 'Europe/Istanbul',
        }),
      ).toEqual([10]);
    });

    it('counts an evening expense on the local last day for a negative offset', async () => {
      await addExpense({ time: '2025-01-31T21:00:00-06:00' });

      expect(await expensesPerPeriod({ range: RANGE, timezone: 'America/Chicago' })).toEqual([10]);
      expect(await expensesPerPeriod({ range: TWO_MONTHS, timezone: 'America/Chicago' })).toEqual([10, 0]);
    });

    it('falls back to UTC days without a stored timezone', async () => {
      await addExpense({ time: '2025-02-01T02:22:00+03:00' });

      expect(await expensesPerPeriod({ range: TWO_MONTHS })).toEqual([10, 0]);
    });

    it('uses and stores the X-Timezone header without a stored timezone, and the stored one over it', async () => {
      await addExpense({ time: '2025-02-01T02:22:00+03:00' });
      const headers = { 'X-Timezone': 'Europe/Istanbul' };

      const fromHeader = await helpers.getCashFlow({ ...TWO_MONTHS, headers, raw: true });
      expect(fromHeader.periods.map((period) => period.expenses)).toEqual([0, 10]);
      expect((await helpers.getUserSettings({ raw: true })).timezone).toBe('Europe/Istanbul');

      await helpers.patchUserSettings({ patch: { timezone: 'UTC' } });
      const fromStored = await helpers.getCashFlow({ ...TWO_MONTHS, headers, raw: true });
      expect(fromStored.periods.map((period) => period.expenses)).toEqual([10, 0]);
    });
  });
});

describe('GET /stats/cash-flow — refunds and splits', () => {
  it('nets a refund out of expenses instead of counting it as income', async () => {
    const account = await helpers.createAccount({ raw: true });
    const category = await helpers.addCustomCategory({ name: uniqueName('Refundable'), color: '#0000aa', raw: true });

    const [expenseTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });
    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: category.id,
        }),
        time: '2025-01-20T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.expenses).toBe(70);
    expect(period.income).toBe(0);
    // Net cash is unchanged by how the refund is presented: 100 out, 30 back.
    expect(period.netFlow).toBe(-70);

    const categoryEntry = period.categories!.find((entry) => entry.categoryId === category.id)!;
    expect(categoryEntry.expenseAmount).toBe(70);
    expect(categoryEntry.incomeAmount).toBe(0);
  });

  it('nets an expense that refunds an income out of income instead of counting it as spend', async () => {
    const account = await helpers.createAccount({ raw: true });
    const category = await helpers.addCustomCategory({ name: uniqueName('Salary'), color: '#00aa00', raw: true });

    const [incomeTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: category.id,
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });
    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        time: '2025-01-20T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: incomeTx.id, refundTxId: refundTx.id });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.income).toBe(70);
    expect(period.expenses).toBe(0);
    expect(period.netFlow).toBe(70);
  });

  it('nets each side of a cross-period refund in its own transaction month', async () => {
    const account = await helpers.createAccount({ raw: true });
    const category = await helpers.addCustomCategory({ name: uniqueName('LateRefund'), color: '#aa00aa', raw: true });

    const [expenseTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });
    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: category.id,
        }),
        time: '2025-02-05T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

    const result = await helpers.getCashFlow({
      from: '2025-01-01',
      to: '2025-02-28',
      granularity: 'monthly',
      raw: true,
    });

    const [january, february] = result.periods;
    expect(january!).toMatchObject({ income: 0, expenses: 70, netFlow: -70 });
    expect(february!).toMatchObject({ income: 0, expenses: 0, netFlow: 0 });
    expect(january!.categories!.find((entry) => entry.categoryId === category.id)).toMatchObject({
      expenseAmount: 70,
      incomeAmount: 0,
    });
    expect(february!.categories!.find((entry) => entry.categoryId === category.id)).toMatchObject({
      expenseAmount: 0,
      incomeAmount: 0,
    });
    expect(result.totals).toMatchObject({ income: 0, expenses: 70, netFlow: -70 });

    const januaryOnly = await helpers.getCashFlow({
      from: '2025-01-01',
      to: '2025-01-31',
      granularity: 'monthly',
      raw: true,
    });
    expect(januaryOnly.periods[0]!).toMatchObject({ income: 0, expenses: 70, netFlow: -70 });

    const februaryOnly = await helpers.getCashFlow({
      from: '2025-02-01',
      to: '2025-02-28',
      granularity: 'monthly',
      raw: true,
    });
    expect(februaryOnly.periods[0]!).toMatchObject({ income: 0, expenses: 0, netFlow: 0 });
  });

  it('nets an income original against expense refunds dated in an earlier month', async () => {
    const account = await helpers.createAccount({ raw: true });

    const createTx = async ({
      amount,
      transactionType,
      time,
    }: {
      amount: number;
      transactionType: TRANSACTION_TYPES;
      time: string;
    }) => {
      const [tx] = await helpers.createTransaction({
        payload: { ...helpers.buildTransactionPayload({ accountId: account.id, amount, transactionType }), time },
        raw: true,
      });
      return tx!;
    };

    // Money lent in September and returned in one October payment, linked with the October
    // income as the original and each September loan as one of its refunds.
    const lentFirst = await createTx({
      amount: 5000,
      transactionType: TRANSACTION_TYPES.expense,
      time: '2025-09-07T12:00:00.000Z',
    });
    const lentSecond = await createTx({
      amount: 20000,
      transactionType: TRANSACTION_TYPES.expense,
      time: '2025-09-23T12:00:00.000Z',
    });
    const repaid = await createTx({
      amount: 25000,
      transactionType: TRANSACTION_TYPES.income,
      time: '2025-10-07T12:00:00.000Z',
    });
    await createTx({ amount: 300, transactionType: TRANSACTION_TYPES.expense, time: '2025-09-15T12:00:00.000Z' });
    await createTx({ amount: 1000, transactionType: TRANSACTION_TYPES.income, time: '2025-10-15T12:00:00.000Z' });

    await helpers.createSingleRefund({ originalTxId: repaid.id, refundTxId: lentFirst.id });
    await helpers.createSingleRefund({ originalTxId: repaid.id, refundTxId: lentSecond.id });

    const result = await helpers.getCashFlow({
      from: '2025-09-01',
      to: '2025-10-31',
      granularity: 'monthly',
      raw: true,
    });

    const [september, october] = result.periods;
    expect(september!).toMatchObject({ income: 0, expenses: 300, netFlow: -300 });
    expect(october!).toMatchObject({ income: 1000, expenses: 0, netFlow: 1000 });
    expect(result.totals).toMatchObject({ income: 1000, expenses: 300, netFlow: 700 });

    const septemberOnly = await helpers.getCashFlow({
      from: '2025-09-01',
      to: '2025-09-30',
      granularity: 'monthly',
      raw: true,
    });
    expect(septemberOnly.periods[0]!).toMatchObject({ income: 0, expenses: 300, netFlow: -300 });

    const octoberOnly = await helpers.getCashFlow({
      from: '2025-10-01',
      to: '2025-10-31',
      granularity: 'monthly',
      raw: true,
    });
    expect(octoberOnly.periods[0]!).toMatchObject({ income: 1000, expenses: 0, netFlow: 1000 });
  });

  it('distributes a split transaction across its categories in the breakdown', async () => {
    const account = await helpers.createAccount({ raw: true });
    const primaryCategory = await helpers.addCustomCategory({
      name: uniqueName('Primary'),
      color: '#aa1100',
      raw: true,
    });
    const splitCategory = await helpers.addCustomCategory({
      name: uniqueName('SplitTarget'),
      color: '#0011aa',
      raw: true,
    });

    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: primaryCategory.id,
          splits: [{ categoryId: splitCategory.id, amount: 30 }],
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.expenses).toBe(100);

    const primaryEntry = period.categories!.find((entry) => entry.categoryId === primaryCategory.id);
    const splitEntry = period.categories!.find((entry) => entry.categoryId === splitCategory.id);
    expect(primaryEntry).toBeDefined();
    expect(splitEntry).toBeDefined();
    expect(primaryEntry!.expenseAmount).toBe(70);
    expect(splitEntry!.expenseAmount).toBe(30);
  });

  it('applies a split-targeted refund to the split category only', async () => {
    const account = await helpers.createAccount({ raw: true });
    const primaryCategory = await helpers.addCustomCategory({
      name: uniqueName('Primary'),
      color: '#aa1100',
      raw: true,
    });
    const splitCategory = await helpers.addCustomCategory({
      name: uniqueName('SplitTarget'),
      color: '#0011aa',
      raw: true,
    });

    const [expenseTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: primaryCategory.id,
          splits: [{ categoryId: splitCategory.id, amount: 30 }],
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });

    const allTransactions = (await helpers.getTransactions({ raw: true }))!;
    const targetSplit = allTransactions.find((tx) => tx.id === expenseTx.id)!.splits![0]!;

    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 20,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: splitCategory.id,
        }),
        time: '2025-01-20T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id, splitId: targetSplit.id });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.expenses).toBe(80);
    expect(period.income).toBe(0);

    const primaryEntry = period.categories!.find((entry) => entry.categoryId === primaryCategory.id)!;
    const splitEntry = period.categories!.find((entry) => entry.categoryId === splitCategory.id)!;
    expect(primaryEntry.expenseAmount).toBe(70);
    expect(splitEntry.expenseAmount).toBe(10);
  });

  it('reports the same expense total as the expenses-structure report over the same range', async () => {
    const account = await helpers.createAccount({ raw: true });
    const primaryCategory = await helpers.addCustomCategory({
      name: uniqueName('Primary'),
      color: '#aa1100',
      raw: true,
    });
    const splitCategory = await helpers.addCustomCategory({
      name: uniqueName('SplitTarget'),
      color: '#0011aa',
      raw: true,
    });

    const [expenseTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: primaryCategory.id,
          splits: [{ categoryId: splitCategory.id, amount: 30 }],
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });
    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 25,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: primaryCategory.id,
        }),
        time: '2025-01-20T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

    const cashFlow = await helpers.getCashFlow({ ...RANGE, raw: true });
    const expensesStructureTotal = await helpers.getExpensesAmountForPeriod({
      from: RANGE.from,
      to: RANGE.to,
      raw: true,
    });

    expect(cashFlow.totals.expenses).toBe(expensesStructureTotal);
    expect(cashFlow.totals.expenses).toBe(75);
  });

  it('nets the in-range half of a refund pair whose counterpart sits before the range', async () => {
    const account = await helpers.createAccount({ raw: true });
    const category = await helpers.addCustomCategory({ name: uniqueName('OutOfRange'), color: '#123456', raw: true });

    // The purchase sits before the queried range; only the refund lands inside it.
    const [expenseTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        time: '2024-12-10T12:00:00.000Z',
      },
      raw: true,
    });
    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: category.id,
        }),
        time: '2025-01-20T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    // The $30 reverses December spend, so it is not January income.
    const period = result.periods[0]!;
    expect(period.income).toBe(0);
    expect(period.expenses).toBe(0);
    expect(period.netFlow).toBe(0);
  });

  it('nets only the refund half that sits in the scoped account', async () => {
    const spendAccount = await helpers.createAccount({ raw: true });
    const refundAccount = await helpers.createAccount({ raw: true });
    const category = await helpers.addCustomCategory({ name: uniqueName('CrossAcc'), color: '#654321', raw: true });

    const [expenseTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: spendAccount.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });
    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: refundAccount.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: category.id,
        }),
        time: '2025-01-20T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

    const scoped = await helpers.getCashFlow({ ...RANGE, accountId: spendAccount.id, raw: true });

    // The purchase is in scope, so its refunded share stops counting as spend; the refund itself
    // never entered this account's income, so nothing is taken out of it.
    const period = scoped.periods[0]!;
    expect(period.income).toBe(0);
    expect(period.expenses).toBe(70);
    expect(period.netFlow).toBe(-70);

    const refundAccountScoped = await helpers.getCashFlow({ ...RANGE, accountId: refundAccount.id, raw: true });
    expect(refundAccountScoped.periods[0]!).toMatchObject({ income: 0, expenses: 0, netFlow: 0 });

    // Unscoped, both halves are present and the pair nets as usual.
    const unscoped = await helpers.getCashFlow({ ...RANGE, raw: true });
    expect(unscoped.periods[0]!.expenses).toBe(70);
    expect(unscoped.periods[0]!.income).toBe(0);
  });

  it('counts a refund with no in-system original as plain income', async () => {
    const account = await helpers.createAccount({ raw: true });

    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 40,
          transactionType: TRANSACTION_TYPES.income,
        }),
        time: '2025-01-15T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: null, refundTxId: refundTx.id });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.income).toBe(40);
    expect(period.expenses).toBe(0);
  });

  it('nets each of several partial refunds against the same original', async () => {
    const account = await helpers.createAccount({ raw: true });
    const category = await helpers.addCustomCategory({ name: uniqueName('Partial'), color: '#abcdef', raw: true });

    const [expenseTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        time: '2025-01-05T12:00:00.000Z',
      },
      raw: true,
    });

    for (const amount of [20, 30]) {
      const [refundTx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount,
            transactionType: TRANSACTION_TYPES.income,
            categoryId: category.id,
          }),
          time: '2025-01-15T12:00:00.000Z',
        },
        raw: true,
      });
      await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });
    }

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.expenses).toBe(50);
    expect(period.income).toBe(0);
    expect(period.netFlow).toBe(-50);
  });

  it('distributes an income transaction split across its categories', async () => {
    const account = await helpers.createAccount({ raw: true });
    const primaryCategory = await helpers.addCustomCategory({
      name: uniqueName('IncomePrimary'),
      color: '#00ffaa',
      raw: true,
    });
    const splitCategory = await helpers.addCustomCategory({
      name: uniqueName('IncomeSplit'),
      color: '#aa00ff',
      raw: true,
    });

    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.income,
          categoryId: primaryCategory.id,
          splits: [{ categoryId: splitCategory.id, amount: 40 }],
        }),
        time: '2025-01-10T12:00:00.000Z',
      },
      raw: true,
    });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.income).toBe(100);

    const primaryEntry = period.categories!.find((entry) => entry.categoryId === primaryCategory.id);
    const splitEntry = period.categories!.find((entry) => entry.categoryId === splitCategory.id);
    expect(primaryEntry).toBeDefined();
    expect(splitEntry).toBeDefined();
    expect(primaryEntry!.incomeAmount).toBe(60);
    expect(splitEntry!.incomeAmount).toBe(40);
  });

  describe('excludedCategoryIds', () => {
    it('drops the excluded category from the period totals and the breakdown', async () => {
      const account = await helpers.createAccount({ raw: true });
      const keptCategory = await helpers.addCustomCategory({ name: uniqueName('Kept'), color: '#112233', raw: true });
      const hiddenCategory = await helpers.addCustomCategory({
        name: uniqueName('Hidden'),
        color: '#332211',
        raw: true,
      });

      for (const [category, amount] of [
        [keptCategory, 40],
        [hiddenCategory, 60],
      ] as const) {
        await helpers.createTransaction({
          payload: {
            ...helpers.buildTransactionPayload({
              accountId: account.id,
              amount,
              transactionType: TRANSACTION_TYPES.expense,
              categoryId: category.id,
            }),
            time: TX_TIME,
          },
          raw: true,
        });
      }

      const result = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [hiddenCategory.id],
        raw: true,
      });

      const period = result.periods[0]!;
      expect(period.expenses).toBe(40);
      expect(period.netFlow).toBe(-40);
      expect(result.totals.expenses).toBe(40);
      expect(period.categories!.some((entry) => entry.categoryId === hiddenCategory.id)).toBe(false);
      expect(period.categories!.find((entry) => entry.categoryId === keptCategory.id)!.expenseAmount).toBe(40);
    });

    it('excludes income as well as expenses', async () => {
      const account = await helpers.createAccount({ raw: true });
      const hiddenCategory = await helpers.addCustomCategory({
        name: uniqueName('HiddenIncome'),
        color: '#445566',
        raw: true,
      });

      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 500,
            transactionType: TRANSACTION_TYPES.income,
            categoryId: hiddenCategory.id,
          }),
          time: TX_TIME,
        },
        raw: true,
      });

      const result = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [hiddenCategory.id],
        raw: true,
      });

      expect(result.totals.income).toBe(0);
      expect(result.totals.netFlow).toBe(0);
    });

    it('removes only the excluded split, leaving the rest of its transaction counted', async () => {
      const account = await helpers.createAccount({ raw: true });
      const primaryCategory = await helpers.addCustomCategory({
        name: uniqueName('PrimaryKept'),
        color: '#aa1100',
        raw: true,
      });
      const splitCategory = await helpers.addCustomCategory({
        name: uniqueName('SplitHidden'),
        color: '#0011aa',
        raw: true,
      });

      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: primaryCategory.id,
            splits: [{ categoryId: splitCategory.id, amount: 30 }],
          }),
          time: TX_TIME,
        },
        raw: true,
      });

      const result = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [splitCategory.id],
        raw: true,
      });

      const period = result.periods[0]!;
      expect(period.expenses).toBe(70);
      expect(period.categories!.find((entry) => entry.categoryId === primaryCategory.id)!.expenseAmount).toBe(70);
      expect(period.categories!.some((entry) => entry.categoryId === splitCategory.id)).toBe(false);
    });

    it('keeps a refunded expense out entirely when its category is excluded', async () => {
      const account = await helpers.createAccount({ raw: true });
      const hiddenCategory = await helpers.addCustomCategory({
        name: uniqueName('HiddenRefunded'),
        color: '#654321',
        raw: true,
      });

      const [expenseTx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: hiddenCategory.id,
          }),
          time: '2025-01-10T12:00:00.000Z',
        },
        raw: true,
      });
      const [refundTx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 30,
            transactionType: TRANSACTION_TYPES.income,
            categoryId: hiddenCategory.id,
          }),
          time: '2025-01-20T12:00:00.000Z',
        },
        raw: true,
      });
      await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

      const result = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [hiddenCategory.id],
        raw: true,
      });

      const period = result.periods[0]!;
      // Both the gross spend and the refund that nets against it belong to the hidden category, so
      // neither the expense nor its negative adjustment may leak into the totals.
      expect(period.expenses).toBe(0);
      expect(period.income).toBe(0);
      expect(period.netFlow).toBe(0);
    });

    it('drops a malformed id from the list and still applies the valid ones', async () => {
      const account = await helpers.createAccount({ raw: true });
      const hiddenCategory = await helpers.addCustomCategory({
        name: uniqueName('HiddenAmongGarbage'),
        color: '#987654',
        raw: true,
      });

      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 80,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: hiddenCategory.id,
          }),
          time: TX_TIME,
        },
        raw: true,
      });

      // `optionalCommaSeparatedIds` filters unparseable entries out rather than rejecting the
      // request, so one bad id must not take the rest of the exclusion list down with it.
      const response = await helpers.makeRequest<GetCashFlowResponse, true>({
        method: 'get',
        url: `/stats/cash-flow?from=${RANGE.from}&to=${RANGE.to}&granularity=monthly&excludedCategoryIds=not-a-uuid,${hiddenCategory.id}`,
        raw: true,
      });

      expect(response.totals.expenses).toBe(0);
    });

    it('hides a subcategory of an excluded parent that the list itself does not name', async () => {
      const account = await helpers.createAccount({ raw: true });
      const parentCategory = await helpers.addCustomCategory({
        name: uniqueName('HiddenParent'),
        color: '#221100',
        raw: true,
      });
      const childCategory = await helpers.addCustomCategory({
        name: uniqueName('HiddenChild'),
        color: '#001122',
        parentId: parentCategory.id,
        raw: true,
      });
      const keptCategory = await helpers.addCustomCategory({ name: uniqueName('Kept'), color: '#123123', raw: true });

      for (const [category, amount] of [
        [childCategory, 200],
        [keptCategory, 50],
      ] as const) {
        await helpers.createTransaction({
          payload: {
            ...helpers.buildTransactionPayload({
              accountId: account.id,
              amount,
              transactionType: TRANSACTION_TYPES.expense,
              categoryId: category.id,
            }),
            time: TX_TIME,
          },
          raw: true,
        });
      }

      // Only the parent is named — the caller saved the exclusion list before the subcategory
      // existed, so the server has to fill in the descendants itself.
      const result = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [parentCategory.id],
        raw: true,
      });

      const period = result.periods[0]!;
      expect(period.expenses).toBe(50);
      expect(result.totals.expenses).toBe(50);
      // The breakdown rolls to roots, so a leaked child would resurface under the hidden parent.
      expect(period.categories!.some((entry) => entry.categoryId === parentCategory.id)).toBe(false);
      expect(period.categories!.find((entry) => entry.categoryId === keptCategory.id)!.expenseAmount).toBe(50);
    });

    it('reports the unfiltered numbers when a cross-category refund has either side excluded', async () => {
      const account = await helpers.createAccount({ raw: true });
      const spendCategory = await helpers.addCustomCategory({
        name: uniqueName('CrossSpend'),
        color: '#111111',
        raw: true,
      });
      const refundCategory = await helpers.addCustomCategory({
        name: uniqueName('CrossRefund'),
        color: '#222222',
        raw: true,
      });

      const [expenseTx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: spendCategory.id,
          }),
          time: '2025-01-10T12:00:00.000Z',
        },
        raw: true,
      });
      const [refundTx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.income,
            categoryId: refundCategory.id,
          }),
          time: '2025-01-20T12:00:00.000Z',
        },
        raw: true,
      });
      await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

      const baseline = await helpers.getCashFlow({ ...RANGE, raw: true });

      const expenseSideExcluded = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [spendCategory.id],
        raw: true,
      });

      // Excluding one side takes that side's gross leg and its netting leg out together, so the
      // pair cancels either way.
      expect(expenseSideExcluded.periods).toEqual(baseline.periods);
      expect(expenseSideExcluded.totals).toEqual(baseline.totals);
      expect(expenseSideExcluded.totals.expenses).toBe(0);
      expect(expenseSideExcluded.totals.income).toBe(0);
      expect(expenseSideExcluded.totals.netFlow).toBe(0);

      const incomeSideExcluded = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [refundCategory.id],
        raw: true,
      });

      expect(incomeSideExcluded.periods).toEqual(baseline.periods);
      expect(incomeSideExcluded.totals).toEqual(baseline.totals);
      expect(incomeSideExcluded.totals.expenses).toBe(0);
      expect(incomeSideExcluded.totals.income).toBe(0);
      expect(incomeSideExcluded.totals.netFlow).toBe(0);
    });

    it('keeps a partial cross-category refund out of income when its expense side is excluded', async () => {
      const account = await helpers.createAccount({ raw: true });
      const spendCategory = await helpers.addCustomCategory({
        name: uniqueName('PartialSpend'),
        color: '#333333',
        raw: true,
      });
      const refundCategory = await helpers.addCustomCategory({
        name: uniqueName('PartialRefund'),
        color: '#444444',
        raw: true,
      });

      const [expenseTx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: spendCategory.id,
          }),
          time: '2025-01-10T12:00:00.000Z',
        },
        raw: true,
      });
      const [refundTx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 30,
            transactionType: TRANSACTION_TYPES.income,
            categoryId: refundCategory.id,
          }),
          time: '2025-01-20T12:00:00.000Z',
        },
        raw: true,
      });
      await helpers.createSingleRefund({ originalTxId: expenseTx.id, refundTxId: refundTx.id });

      const baseline = await helpers.getCashFlow({ ...RANGE, raw: true });
      expect(baseline.totals.expenses).toBe(70);
      expect(baseline.totals.income).toBe(0);

      const result = await helpers.getCashFlow({
        ...RANGE,
        excludedCategoryIds: [spendCategory.id],
        raw: true,
      });

      // The hidden expense takes its refund's netting leg with it, so the $30 that came back is
      // still not income — it reversed spend the caller chose not to see.
      const period = result.periods[0]!;
      expect(period.expenses).toBe(0);
      expect(period.income).toBe(0);
      expect(period.netFlow).toBe(0);
      expect(period.categories!.some((entry) => entry.categoryId === refundCategory.id)).toBe(false);
    });
  });

  describe('categoryIds filter', () => {
    it('keeps a split outside the selection out of the totals as well as the breakdown', async () => {
      const account = await helpers.createAccount({ raw: true });
      const selectedCategory = await helpers.addCustomCategory({
        name: uniqueName('Selected'),
        color: '#aa1100',
        raw: true,
      });
      const otherCategory = await helpers.addCustomCategory({
        name: uniqueName('Unselected'),
        color: '#0011aa',
        raw: true,
      });

      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: selectedCategory.id,
            splits: [{ categoryId: otherCategory.id, amount: 30 }],
          }),
          time: TX_TIME,
        },
        raw: true,
      });

      const result = await helpers.getCashFlow({
        ...RANGE,
        categoryIds: [selectedCategory.id],
        raw: true,
      });

      const period = result.periods[0]!;
      expect(period.expenses).toBe(70);
      expect(result.totals.expenses).toBe(70);
      expect(period.categories!.find((entry) => entry.categoryId === selectedCategory.id)!.expenseAmount).toBe(70);
      expect(period.categories!.some((entry) => entry.categoryId === otherCategory.id)).toBe(false);

      // The stacked bars sum the breakdown, so the headline total has to equal that sum.
      const breakdownTotal = period.categories!.reduce((sum, entry) => sum + entry.expenseAmount, 0);
      expect(breakdownTotal).toBe(period.expenses);
    });

    it('counts a split into a subcategory of the selected category', async () => {
      const account = await helpers.createAccount({ raw: true });
      const parentCategory = await helpers.addCustomCategory({
        name: uniqueName('SelectedParent'),
        color: '#aa1100',
        raw: true,
      });
      const childCategory = await helpers.addCustomCategory({
        name: uniqueName('SelectedChild'),
        color: '#0011aa',
        parentId: parentCategory.id,
        raw: true,
      });

      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId: parentCategory.id,
            splits: [{ categoryId: childCategory.id, amount: 30 }],
          }),
          time: TX_TIME,
        },
        raw: true,
      });

      const result = await helpers.getCashFlow({
        ...RANGE,
        categoryIds: [parentCategory.id],
        raw: true,
      });

      const period = result.periods[0]!;
      // A subcategory is part of the selection, so its split rolls up to the selected parent.
      expect(period.expenses).toBe(100);
      expect(result.totals.expenses).toBe(100);
      expect(period.categories!.find((entry) => entry.categoryId === parentCategory.id)!.expenseAmount).toBe(100);
    });
  });
});

describe('GET /stats/cash-flow — savings categories setting', () => {
  type TxCategoryId = Parameters<typeof helpers.buildTransactionPayload>[0]['categoryId'];

  /** One bucket holding $1000 income, $200 spent in the savings category and $100 elsewhere. */
  const seedPeriod = async ({
    savingsCategoryId,
    otherCategoryId,
  }: {
    savingsCategoryId: TxCategoryId;
    otherCategoryId: TxCategoryId;
  }) => {
    const account = await helpers.createAccount({ raw: true });

    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 1000,
          transactionType: TRANSACTION_TYPES.income,
        }),
        time: TX_TIME,
      },
      raw: true,
    });

    for (const [categoryId, amount] of [
      [savingsCategoryId, 200],
      [otherCategoryId, 100],
    ] as const) {
      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount,
            transactionType: TRANSACTION_TYPES.expense,
            categoryId,
          }),
          time: TX_TIME,
        },
        raw: true,
      });
    }
  };

  const createCategoryPair = () =>
    Promise.all([
      helpers.addCustomCategory({ name: uniqueName('Savings'), color: '#00aa88', raw: true }),
      helpers.addCustomCategory({ name: uniqueName('Groceries'), color: '#aa0088', raw: true }),
    ]);

  it('counts savings spend until the setting names its category', async () => {
    const [savingsCategory, otherCategory] = await createCategoryPair();
    const unrelatedCategory = await helpers.addCustomCategory({
      name: uniqueName('Unrelated'),
      color: '#010203',
      raw: true,
    });
    await seedPeriod({ savingsCategoryId: savingsCategory.id, otherCategoryId: otherCategory.id });

    const baseline = await helpers.getCashFlow({ ...RANGE, raw: true });

    const baselinePeriod = baseline.periods[0]!;
    expect(baselinePeriod.expenses).toBe(300);
    expect(baselinePeriod.netFlow).toBe(700);
    expect(baseline.totals.savingsRate).toBe(70);
    expect(baselinePeriod.categories!.find((entry) => entry.categoryId === savingsCategory.id)!.expenseAmount).toBe(
      200,
    );

    await helpers.patchUserSettings({ patch: { savingsCategoryIds: [unrelatedCategory.id] }, raw: true });

    const unrelated = await helpers.getCashFlow({ ...RANGE, raw: true });

    expect(unrelated.periods).toEqual(baseline.periods);
    expect(unrelated.totals).toEqual(baseline.totals);
    expect(unrelated.totals.expenses).toBe(300);

    await helpers.patchUserSettings({ patch: { savingsCategoryIds: [savingsCategory.id] }, raw: true });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.expenses).toBe(100);
    expect(period.income).toBe(1000);
    expect(period.netFlow).toBe(900);
    expect(result.totals.expenses).toBe(100);
    expect(result.totals.savingsRate).toBe(90);
    expect(period.categories!.some((entry) => entry.categoryId === savingsCategory.id)).toBe(false);
    expect(period.categories!.find((entry) => entry.categoryId === otherCategory.id)!.expenseAmount).toBe(100);
  }, 60_000);

  it('excludes spend filed under a subcategory of a listed savings category', async () => {
    const parentCategory = await helpers.addCustomCategory({
      name: uniqueName('SavingsParent'),
      color: '#00aa88',
      raw: true,
    });
    const [childCategory, otherCategory] = await Promise.all([
      helpers.addCustomCategory({
        name: uniqueName('SavingsChild'),
        color: '#0088aa',
        parentId: parentCategory.id,
        raw: true,
      }),
      helpers.addCustomCategory({ name: uniqueName('Groceries'), color: '#aa0088', raw: true }),
    ]);

    await seedPeriod({ savingsCategoryId: childCategory.id, otherCategoryId: otherCategory.id });
    await helpers.patchUserSettings({ patch: { savingsCategoryIds: [parentCategory.id] }, raw: true });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.expenses).toBe(100);
    expect(period.netFlow).toBe(900);
    // The breakdown rolls to roots, so a leaked child would resurface under the savings parent.
    expect(period.categories!.some((entry) => entry.categoryId === parentCategory.id)).toBe(false);
  });

  it('counts the cash leg of a loan payment as an expense, and never the loan-side income leg', async () => {
    const loan = await helpers.createLoan({
      payload: helpers.buildCreateLoanPayload({ initialBalance: 2_500, originalPrincipal: 2_500 }),
      raw: true,
    });
    const sourceAccount = await helpers.createAccount({ raw: true });

    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({ accountId: sourceAccount.id, amount: 300 }),
        time: TX_TIME,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        destinationAmount: 300,
        destinationAccountId: loan.id as RecordId,
      },
      raw: true,
    });

    const result = await helpers.getCashFlow({ ...RANGE, raw: true });

    const period = result.periods[0]!;
    expect(period.expenses).toBe(300);
    expect(period.income).toBe(0);
    expect(period.netFlow).toBe(-300);
  });
});

describe('GET /stats/cash-flow – page-level scope filters', () => {
  const expenseAt = async ({
    accountId,
    amount,
    payeeId,
  }: {
    accountId: RecordId;
    amount: number;
    payeeId?: RecordId;
  }) => {
    const [tx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId,
          amount,
          transactionType: TRANSACTION_TYPES.expense,
          ...(payeeId ? { payeeId } : {}),
        }),
        time: TX_TIME,
      },
      raw: true,
    });
    return tx;
  };

  it('accountIds narrows to the selected accounts and wins over accountId', async () => {
    const accountA = await helpers.createAccount({ raw: true });
    const accountB = await helpers.createAccount({ raw: true });

    await expenseAt({ accountId: accountA.id, amount: 50 });
    await expenseAt({ accountId: accountB.id, amount: 70 });

    const both = await helpers.getCashFlow({ ...RANGE, raw: true });
    expect(both.periods[0]!.expenses).toBe(120);

    const onlyA = await helpers.getCashFlow({
      ...RANGE,
      accountIds: [accountA.id],
      raw: true,
    });
    expect(onlyA.periods[0]!.expenses).toBe(50);

    const conflicting = await helpers.getCashFlow({
      ...RANGE,
      accountId: accountB.id,
      accountIds: [accountA.id],
      raw: true,
    });
    expect(conflicting.periods[0]!.expenses).toBe(50);
  });

  it('payeeIds keeps only transactions linked to the selected payees', async () => {
    const account = await helpers.createAccount({ raw: true });
    const payeeA = await helpers.createPayee({
      payload: { name: uniqueName('Acme') },
      raw: true,
    });
    const payeeB = await helpers.createPayee({
      payload: { name: uniqueName('Globex') },
      raw: true,
    });

    await expenseAt({ accountId: account.id, amount: 40, payeeId: payeeA.id });
    await expenseAt({ accountId: account.id, amount: 25, payeeId: payeeB.id });
    await expenseAt({ accountId: account.id, amount: 10 });

    const result = await helpers.getCashFlow({
      ...RANGE,
      payeeIds: [payeeA.id],
      raw: true,
    });
    expect(result.periods[0]!.expenses).toBe(40);
  });

  it('tagIds counts a transaction carrying two selected tags exactly once', async () => {
    const account = await helpers.createAccount({ raw: true });
    const tagA = await helpers.createTag({
      payload: { name: uniqueName('TagA'), color: '#ff0000' },
      raw: true,
    });
    const tagB = await helpers.createTag({
      payload: { name: uniqueName('TagB'), color: '#00ff00' },
      raw: true,
    });

    const doubleTagged = await expenseAt({ accountId: account.id, amount: 50 });
    await helpers.addTransactionsToTag({
      tagId: tagA.id,
      transactionIds: [doubleTagged.id],
    });
    await helpers.addTransactionsToTag({
      tagId: tagB.id,
      transactionIds: [doubleTagged.id],
    });

    const singleTagged = await expenseAt({ accountId: account.id, amount: 30 });
    await helpers.addTransactionsToTag({
      tagId: tagA.id,
      transactionIds: [singleTagged.id],
    });

    await expenseAt({ accountId: account.id, amount: 20 });

    const result = await helpers.getCashFlow({
      ...RANGE,
      tagIds: [tagA.id, tagB.id],
      raw: true,
    });
    expect(result.periods[0]!.expenses).toBe(80);
  });

  it('excludedPayeeIds drops the excluded payee while a payee-less transaction stays', async () => {
    const account = await helpers.createAccount({ raw: true });
    const payee = await helpers.createPayee({ payload: { name: uniqueName('Acme') }, raw: true });

    await expenseAt({ accountId: account.id, amount: 40, payeeId: payee.id });
    await expenseAt({ accountId: account.id, amount: 15 });

    const result = await helpers.getCashFlow({ ...RANGE, excludedPayeeIds: [payee.id], raw: true });
    expect(result.periods[0]!.expenses).toBe(15);
  });

  it('excludedTagIds drops a transaction carrying an excluded tag and keeps an untagged one', async () => {
    const account = await helpers.createAccount({ raw: true });
    const excludedTag = await helpers.createTag({
      payload: { name: uniqueName('Hidden'), color: '#ff0000' },
      raw: true,
    });
    const otherTag = await helpers.createTag({ payload: { name: uniqueName('Other'), color: '#00ff00' }, raw: true });

    const tagged = await expenseAt({ accountId: account.id, amount: 70 });
    await helpers.addTransactionsToTag({ tagId: excludedTag.id, transactionIds: [tagged.id] });
    await helpers.addTransactionsToTag({ tagId: otherTag.id, transactionIds: [tagged.id] });

    await expenseAt({ accountId: account.id, amount: 25 });

    const result = await helpers.getCashFlow({ ...RANGE, excludedTagIds: [excludedTag.id], raw: true });
    expect(result.periods[0]!.expenses).toBe(25);
  });

  it('empty state: a tag with no transactions reports zero for the period', async () => {
    const account = await helpers.createAccount({ raw: true });
    const unusedTag = await helpers.createTag({
      payload: { name: uniqueName('Unused'), color: '#123456' },
      raw: true,
    });

    await expenseAt({ accountId: account.id, amount: 90 });

    const result = await helpers.getCashFlow({
      ...RANGE,
      tagIds: [unusedTag.id],
      raw: true,
    });
    expect(result.periods[0]!.expenses).toBe(0);
    expect(result.totals.expenses).toBe(0);
  });
});

const expenseOn = async ({ accountId, amount, time }: { accountId: RecordId; amount: number; time: string }) => {
  const [tx] = await helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({ accountId, amount, transactionType: TRANSACTION_TYPES.expense }),
      time,
    },
    raw: true,
  });
  return tx;
};

describe('GET /stats/cash-flow – daily granularity', () => {
  it('returns one bucket per day and lands expenses on their own day, boundary days included', async () => {
    const account = await helpers.createAccount({ raw: true });

    await expenseOn({ accountId: account.id, amount: 10, time: '2025-01-01T00:00:00.000Z' });
    await expenseOn({ accountId: account.id, amount: 20, time: '2025-01-15T12:00:00.000Z' });
    await expenseOn({ accountId: account.id, amount: 5, time: '2025-01-15T18:00:00.000Z' });
    await expenseOn({ accountId: account.id, amount: 40, time: '2025-01-31T23:59:59.000Z' });
    await expenseOn({ accountId: account.id, amount: 99, time: '2025-02-01T00:00:00.000Z' });

    const original = await expenseOn({ accountId: account.id, amount: 100, time: '2025-01-10T12:00:00.000Z' });
    const [refundTx] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.income,
        }),
        time: '2025-01-12T12:00:00.000Z',
      },
      raw: true,
    });
    await helpers.createSingleRefund({ originalTxId: original.id, refundTxId: refundTx.id });

    const result = await helpers.getCashFlow({ from: '2025-01-01', to: '2025-01-31', granularity: 'daily', raw: true });

    expect(result.periods).toHaveLength(31);
    result.periods.forEach((period, index) => {
      const day = `2025-01-${String(index + 1).padStart(2, '0')}`;
      expect(period.periodStart).toBe(day);
      expect(period.periodEnd).toBe(day);
    });

    const expensesByDay = Object.fromEntries(result.periods.map((p) => [p.periodStart, p.expenses]));
    expect(expensesByDay['2025-01-01']).toBe(10);
    expect(expensesByDay['2025-01-10']).toBe(70);
    expect(expensesByDay['2025-01-12']).toBe(0);
    expect(expensesByDay['2025-01-15']).toBe(25);
    expect(expensesByDay['2025-01-31']).toBe(40);
    expect(expensesByDay['2025-01-02']).toBe(0);

    expect(result.periods.find((p) => p.periodStart === '2025-01-12')!.income).toBe(0);
    expect(result.totals.expenses).toBe(145);
  });

  it('returns a zeroed bucket for every day when the range has no transactions', async () => {
    const result = await helpers.getCashFlow({ from: '2025-03-01', to: '2025-03-07', granularity: 'daily', raw: true });

    expect(result.periods.map((p) => p.periodStart)).toEqual([
      '2025-03-01',
      '2025-03-02',
      '2025-03-03',
      '2025-03-04',
      '2025-03-05',
      '2025-03-06',
      '2025-03-07',
    ]);
    result.periods.forEach((period) => {
      expect(period.income).toBe(0);
      expect(period.expenses).toBe(0);
      expect(period.netFlow).toBe(0);
    });
    expect(result.totals.expenses).toBe(0);
  });

  it('rejects an unknown granularity with 422', async () => {
    const response = await helpers.makeRequest({
      method: 'get',
      url: '/stats/cash-flow?from=2025-01-01&to=2025-01-31&granularity=hourly',
    });

    expect(response.statusCode).toBe(422);
  });

  it('rejects a daily range longer than a year with 422', async () => {
    const response = await helpers.getCashFlow({ from: '2024-01-01', to: '2025-12-31', granularity: 'daily' });

    expect(response.statusCode).toBe(422);
  });

  it('accepts exactly 366 daily buckets and rejects 367', async () => {
    const atCap = await helpers.getCashFlow({ from: '2024-01-01', to: '2024-12-31', granularity: 'daily' });
    expect(atCap.statusCode).toBe(200);
    expect(helpers.extractResponse(atCap).periods).toHaveLength(366);

    const overCap = await helpers.getCashFlow({ from: '2024-01-01', to: '2025-01-01', granularity: 'daily' });
    expect(overCap.statusCode).toBe(422);
  });
});

describe('GET /stats/cash-flow — payday setting', () => {
  it('starts monthly buckets on the payday', async () => {
    const account = await helpers.createAccount({ raw: true });
    for (const time of ['2025-01-14T12:00:00.000Z', '2025-01-15T12:00:00.000Z']) {
      await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            transactionType: TRANSACTION_TYPES.income,
          }),
          time,
        },
        raw: true,
      });
    }

    await helpers.patchUserSettings({ patch: { payday: 15 }, raw: true });

    const result = await helpers.getCashFlow({
      from: '2024-12-15',
      to: '2025-02-14',
      granularity: 'monthly',
      alignToPayday: true,
      raw: true,
    });

    expect(result.periods.map(({ periodStart, periodEnd, income }) => ({ periodStart, periodEnd, income }))).toEqual([
      { periodStart: '2024-12-15', periodEnd: '2025-01-14', income: 100 },
      { periodStart: '2025-01-15', periodEnd: '2025-02-14', income: 100 },
    ]);
  });

  it('keeps calendar buckets unless the caller opts in', async () => {
    await helpers.patchUserSettings({ patch: { payday: 15 }, raw: true });

    const result = await helpers.getCashFlow({
      from: '2025-01-01',
      to: '2025-02-28',
      granularity: 'monthly',
      raw: true,
    });

    expect(result.periods.map(({ periodStart, periodEnd }) => ({ periodStart, periodEnd }))).toEqual([
      { periodStart: '2025-01-01', periodEnd: '2025-01-31' },
      { periodStart: '2025-02-01', periodEnd: '2025-02-28' },
    ]);
  });
});
