import { type RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { NONEXISTENT_ID } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';

const TIME = '2025-01-10T12:00:00.000Z';
const RANGE = { from: '2025-01-01', to: '2025-01-31' };

type SpendingsResponse = Record<string, { amount: number }>;

/** The Reddit case: 26.88 of groceries, 10.00 of it shared (7.50 groceries + 2.50 household). */
const seedSharedGroceries = async () => {
  const account = await helpers.createAccount({ raw: true });
  const [groceries, household] = await Promise.all([
    helpers.addCustomCategory({ name: 'Groceries', color: '#00AA00', raw: true }),
    helpers.addCustomCategory({ name: 'Household', color: '#0000AA', raw: true }),
  ]);
  const [sh, home] = await Promise.all([
    helpers.createTag({ payload: { name: 'sh', color: '#ff0000' }, raw: true }),
    helpers.createTag({ payload: { name: 'home', color: '#00ff00' }, raw: true }),
  ]);
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: account.id,
      amount: 26.88,
      categoryId: groceries.id,
      time: TIME,
      splits: [
        { categoryId: groceries.id, amount: 7.5, tagIds: [sh.id] },
        { categoryId: household.id, amount: 2.5, tagIds: [sh.id, home.id] },
      ],
    }),
    raw: true,
  });

  return { account, groceries, household, sh, home, tx: tx! };
};

const refund = async ({
  accountId,
  originalTxId,
  amount,
  splitId,
}: {
  accountId: RecordId;
  originalTxId: string;
  amount: number;
  splitId?: string;
}) => {
  const [refundTx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId,
      amount,
      time: TIME,
      transactionType: TRANSACTION_TYPES.income,
    }),
    raw: true,
  });
  await helpers.createSingleRefund({ originalTxId, refundTxId: refundTx!.id, splitId }, true);
};

const householdSplitId = async ({ txId, householdId }: { txId: string; householdId: string }) => {
  const fetched = await helpers.getTransactionById({ id: txId, raw: true });
  return fetched!.splits!.find((split) => split.categoryId === householdId)!.id;
};

const spendings = async (filters: Parameters<typeof helpers.getSpendingsByCategories>[0] = {}) =>
  (await helpers.getSpendingsByCategories({ ...RANGE, ...filters, raw: true })) as SpendingsResponse;

const cashFlowExpenses = async (
  filters: {
    tagIds?: string[];
    excludedTagIds?: string[];
    categoryIds?: string[];
    excludedCategoryIds?: string[];
  } = {},
) => (await helpers.getCashFlow({ ...RANGE, granularity: 'monthly', ...filters, raw: true })).totals.expenses;

const cumulativeExpenses = async (
  filters: Omit<Parameters<typeof helpers.getCumulativeData>[0], 'from' | 'to' | 'metric'>,
) => (await helpers.getCumulativeData({ ...RANGE, metric: 'expenses', ...filters, raw: true })).currentPeriod.total;

const pivot = async ({
  rowDimension,
  categoryIds,
}: {
  rowDimension: 'tag' | 'category' | 'payee';
  categoryIds?: string[];
}) => {
  const report = await helpers.getPivotReport({
    ...RANGE,
    granularity: 'monthly',
    rowDimension,
    measure: 'expense',
    categoryIds,
    raw: true,
  });
  return report.rows.map((row) => ({ label: row.label, total: row.total }));
};

const pivotByTag = () => pivot({ rowDimension: 'tag' });

const trackerStats = async ({ id }: { id: string }) => (await helpers.getTrackerStats({ id, raw: true }))!;

describe('Split tags in reports', () => {
  describe('spendings by categories', () => {
    it('counts only the split parts carrying a filtered tag', async () => {
      const { groceries, household, sh, home } = await seedSharedGroceries();

      const shared = await spendings({ tagIds: [sh.id] });
      expect(shared[groceries.id]!.amount).toBe(7.5);
      expect(shared[household.id]!.amount).toBe(2.5);

      const withoutHome = await spendings({ excludedTagIds: [home.id] });
      expect(withoutHome[groceries.id]!.amount).toBe(24.38);
      expect(withoutHome[household.id]).toBeUndefined();

      // No single part is both `home` and groceries.
      expect(await spendings({ tagIds: [home.id], categoryIds: [groceries.id] })).toEqual({
        [groceries.id]: expect.objectContaining({ amount: 0 }),
      });
    });

    it('nets a split-targeted refund against that split only, and ignores a whole-transaction refund', async () => {
      const { account, groceries, household, sh, home, tx } = await seedSharedGroceries();
      await refund({ accountId: account.id, originalTxId: tx.id, amount: 2 });
      await refund({
        accountId: account.id,
        originalTxId: tx.id,
        amount: 1,
        splitId: await householdSplitId({ txId: tx.id, householdId: household.id }),
      });

      const shared = await spendings({ tagIds: [sh.id] });
      expect(shared[groceries.id]!.amount).toBe(7.5);
      expect(shared[household.id]!.amount).toBe(1.5);
      expect((await spendings({ tagIds: [home.id] }))[household.id]!.amount).toBe(1.5);
    });

    it('returns nothing for a tag no transaction carries', async () => {
      await seedSharedGroceries();
      const unused = await helpers.createTag({ payload: { name: 'unused', color: '#000000' }, raw: true });

      expect(await spendings({ tagIds: [unused.id] })).toEqual({});
    });
  });

  describe('cash flow', () => {
    it('sums only the matching parts and nets a split-targeted refund', async () => {
      const { account, household, sh, home, tx } = await seedSharedGroceries();

      expect(await cashFlowExpenses({ tagIds: [sh.id] })).toBe(10);
      expect(await cashFlowExpenses({ excludedTagIds: [home.id] })).toBe(24.38);
      expect(await cashFlowExpenses()).toBe(26.88);

      await refund({
        accountId: account.id,
        originalTxId: tx.id,
        amount: 1,
        splitId: await householdSplitId({ txId: tx.id, householdId: household.id }),
      });
      expect(await cashFlowExpenses({ tagIds: [sh.id] })).toBe(9);
    });

    it('reports zero for a tag no transaction carries', async () => {
      await seedSharedGroceries();
      const unused = await helpers.createTag({ payload: { name: 'unused', color: '#000000' }, raw: true });

      expect(await cashFlowExpenses({ tagIds: [unused.id] })).toBe(0);
    });
  });

  describe('pivot by tag', () => {
    it('fans each part out into its own tags and nets refunds against the tags of the part they reverse', async () => {
      const { account, household, tx } = await seedSharedGroceries();

      expect(await pivotByTag()).toEqual([
        { label: 'Untagged', total: 16.88 },
        { label: 'sh', total: 10 },
        { label: 'home', total: 2.5 },
      ]);

      await refund({
        accountId: account.id,
        originalTxId: tx.id,
        amount: 1,
        splitId: await householdSplitId({ txId: tx.id, householdId: household.id }),
      });
      await refund({ accountId: account.id, originalTxId: tx.id, amount: 2 });

      expect(await pivotByTag()).toEqual([
        { label: 'Untagged', total: 14.88 },
        { label: 'sh', total: 9 },
        { label: 'home', total: 1.5 },
      ]);
    });

    it('returns no rows without transactions', async () => {
      expect(await pivotByTag()).toEqual([]);
    });
  });

  describe('category filter on split parts', () => {
    it('cash flow counts only the parts in a selected category and drops only the parts in an excluded one', async () => {
      const { groceries, household } = await seedSharedGroceries();

      expect(await cashFlowExpenses({ categoryIds: [household.id] })).toBe(2.5);
      expect(await cashFlowExpenses({ categoryIds: [groceries.id] })).toBe(24.38);
      expect(await cashFlowExpenses({ excludedCategoryIds: [household.id] })).toBe(24.38);
    });

    it('pivot counts only the parts in a selected category on every dimension', async () => {
      const { household } = await seedSharedGroceries();
      const categoryIds = [household.id];

      expect(await pivot({ rowDimension: 'category', categoryIds })).toEqual([{ label: 'Household', total: 2.5 }]);
      expect(await pivot({ rowDimension: 'payee', categoryIds })).toEqual([{ label: expect.any(String), total: 2.5 }]);
      expect(
        (await pivot({ rowDimension: 'tag', categoryIds })).toSorted((a, b) => a.label.localeCompare(b.label)),
      ).toEqual([
        { label: 'home', total: 2.5 },
        { label: 'sh', total: 2.5 },
      ]);
    });

    it('does not net a refund of a transaction none of whose parts match the filter', async () => {
      const { account, groceries, household } = await seedSharedGroceries();
      // Filed under groceries but split entirely into household, so no part of it is groceries.
      const [fullySplit] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 5,
          categoryId: groceries.id,
          time: TIME,
          splits: [{ categoryId: household.id, amount: 5 }],
        }),
        raw: true,
      });
      await refund({ accountId: account.id, originalTxId: fullySplit!.id, amount: 2 });
      const categoryIds = [groceries.id];

      expect(await cashFlowExpenses({ categoryIds })).toBe(24.38);
      expect(await cumulativeExpenses({ categoryIds })).toBe(24.38);
      expect(await pivot({ rowDimension: 'category', categoryIds })).toEqual([{ label: 'Groceries', total: 24.38 }]);
      expect(await pivot({ rowDimension: 'payee', categoryIds })).toEqual([
        { label: expect.any(String), total: 24.38 },
      ]);
    });

    it('returns nothing for a category no part is filed under', async () => {
      await seedSharedGroceries();
      const unused = await helpers.addCustomCategory({ name: 'Unused', color: '#000000', raw: true });

      expect(await cashFlowExpenses({ categoryIds: [unused.id] })).toBe(0);
      expect(await pivot({ rowDimension: 'category', categoryIds: [unused.id] })).toEqual([]);
    });
  });

  describe('trackers', () => {
    it('links the transaction by a split tag and counts only the parts matching the rules', async () => {
      const { groceries, household, sh, tx } = await seedSharedGroceries();

      const tagTracker = await helpers.createTracker({
        name: 'Shared',
        rulesEnabled: true,
        tagIds: [sh.id],
        raw: true,
      });
      const linked = await helpers.getTransactions({ trackerIds: [tagTracker.id], limit: 10, raw: true });
      expect(linked.map((row) => row.id)).toEqual([tx.id]);
      expect((await trackerStats({ id: tagTracker.id })).summary).toMatchObject({
        actualExpense: 10,
        transactionsCount: 1,
      });

      const spending = await helpers.getTrackerSpendingStats({ id: tagTracker.id, raw: true });
      expect(spending.spendingsByCategory.map(({ categoryId, amount }) => ({ categoryId, amount }))).toEqual([
        { categoryId: groceries.id, amount: 7.5 },
        { categoryId: household.id, amount: 2.5 },
      ]);
      expect(spending.spendingsByCurrency[0]!.amount).toBeCloseTo(10, 2);

      const categoryTracker = await helpers.createTracker({
        name: 'Household',
        rulesEnabled: true,
        categoryIds: [household.id],
        raw: true,
      });
      expect((await trackerStats({ id: categoryTracker.id })).summary.actualExpense).toBe(2.5);
    });

    it('credits each counted part to the line of its own category', async () => {
      const { groceries, household, sh } = await seedSharedGroceries();
      const tracker = await helpers.createTracker({ name: 'Shared', rulesEnabled: true, tagIds: [sh.id], raw: true });
      const [groceriesLine, householdLine] = await Promise.all([
        helpers.createTrackerLine({
          trackerId: tracker.id,
          payload: { name: 'Groceries', categoryIds: [groceries.id] },
          raw: true,
        }),
        helpers.createTrackerLine({
          trackerId: tracker.id,
          payload: { name: 'Household', categoryIds: [household.id] },
          raw: true,
        }),
      ]);

      const stats = await trackerStats({ id: tracker.id });
      expect(stats.lines).toEqual(
        expect.arrayContaining([
          { lineId: groceriesLine.id, spent: 7.5 },
          { lineId: householdLine.id, spent: 2.5 },
        ]),
      );
      expect(stats.otherSpent).toBe(0);
    });

    it('nets a split-targeted refund against that split and ignores a refund of an uncounted part', async () => {
      const { account, household, sh, tx } = await seedSharedGroceries();
      await refund({
        accountId: account.id,
        originalTxId: tx.id,
        amount: 1,
        splitId: await householdSplitId({ txId: tx.id, householdId: household.id }),
      });
      await refund({ accountId: account.id, originalTxId: tx.id, amount: 2 });

      const tracker = await helpers.createTracker({ name: 'Shared', rulesEnabled: true, tagIds: [sh.id], raw: true });

      expect((await trackerStats({ id: tracker.id })).summary.actualExpense).toBe(9);
      const spending = await helpers.getTrackerSpendingStats({ id: tracker.id, raw: true });
      expect(spending.spendingsByCategory.find((item) => item.categoryId === household.id)!.amount).toBe(1.5);
    });

    it('counts a hand-linked transaction whole when no rule matches it', async () => {
      const { tx } = await seedSharedGroceries();
      const tracker = await helpers.createTracker({ name: 'Manual', raw: true });
      await helpers.addTransactionsToTracker({ id: tracker.id, payload: { transactionIds: [tx.id] }, raw: true });

      expect((await trackerStats({ id: tracker.id })).summary.actualExpense).toBe(26.88);
    });

    it('counts nothing when no transaction carries the rule tag', async () => {
      await seedSharedGroceries();
      const unused = await helpers.createTag({ payload: { name: 'unused', color: '#000000' }, raw: true });
      const tracker = await helpers.createTracker({
        name: 'Empty',
        rulesEnabled: true,
        tagIds: [unused.id],
        raw: true,
      });

      expect((await trackerStats({ id: tracker.id })).summary).toMatchObject({
        actualExpense: 0,
        transactionsCount: 0,
      });
      expect((await helpers.getTrackerSpendingStats({ id: tracker.id, raw: true })).spendingsByCategory).toEqual([]);
    });

    it('returns 404 for the stats of an unknown tracker', async () => {
      const res = await helpers.getTrackerStats({ id: NONEXISTENT_ID });

      expect(res.statusCode).toBe(ERROR_CODES.NotFoundError);
    });
  });

  describe('cumulative', () => {
    it('counts only the parts matching a tag or category filter', async () => {
      const { groceries, household, sh, home } = await seedSharedGroceries();

      expect(await cumulativeExpenses({})).toBe(26.88);
      expect(await cumulativeExpenses({ tagIds: [sh.id] })).toBe(10);
      expect(await cumulativeExpenses({ excludedTagIds: [home.id] })).toBe(24.38);
      expect(await cumulativeExpenses({ categoryIds: [household.id] })).toBe(2.5);
      expect(await cumulativeExpenses({ excludedCategoryIds: [household.id] })).toBe(24.38);
      expect(await cumulativeExpenses({ tagIds: [home.id], categoryIds: [groceries.id] })).toBe(0);
    });

    it('nets a refund aimed at a tagged split under that tag', async () => {
      const { account, household, sh, tx } = await seedSharedGroceries();
      await refund({
        accountId: account.id,
        originalTxId: tx.id,
        amount: 1,
        splitId: await householdSplitId({ txId: tx.id, householdId: household.id }),
      });

      expect(await cumulativeExpenses({ tagIds: [sh.id] })).toBe(9);
    });

    it('rejects an unknown metric under a tag filter', async () => {
      const { sh } = await seedSharedGroceries();
      const res = await helpers.getCumulativeData({
        ...RANGE,
        metric: 'bogus' as Parameters<typeof helpers.getCumulativeData>[0]['metric'],
        tagIds: [sh.id],
      });

      expect(res.statusCode).toBe(422);
    });
  });
});
