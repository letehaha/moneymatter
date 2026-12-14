import { BLANK_FILTER_VALUE, type TransactionModel } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

const listRows = async (filters: Parameters<typeof helpers.getTransactions>[0] = {}) =>
  (await helpers.getTransactions({ ...filters, raw: true })) as unknown as TransactionModel[];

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
      splits: [
        { categoryId: groceries.id, amount: 7.5, tagIds: [sh.id] },
        { categoryId: household.id, amount: 2.5, tagIds: [sh.id, home.id] },
      ],
    }),
    raw: true,
  });

  return { account, groceries, household, sh, home, tx: tx! };
};

/** Each visible row counts its matched share (or its whole amount), and those add up to the summary. */
const expectRowsAddUpToSummary = async ({ filters }: { filters: Record<string, unknown> }) => {
  const [rows, summary] = await Promise.all([
    listRows(filters),
    helpers.getTransactionsSummary({ ...filters, raw: true }),
  ]);
  const rowsTotal = rows.reduce((sum, row) => sum + (row.matchedRefAmount ?? row.refAmount), 0);
  expect(summary.count).toBe(rows.length);
  expect(summary.expense).toBeCloseTo(rowsTotal, 8);
  return { rows, summary };
};

describe('Split tags', () => {
  describe('filtering by tags on splits', () => {
    it('counts only the tagged parts of a split transaction under a tag filter', async () => {
      const { groceries, sh, tx } = await seedSharedGroceries();

      const { rows, summary } = await expectRowsAddUpToSummary({ filters: { tagIds: [sh.id] } });

      expect(rows.map((row) => row.id)).toEqual([tx.id]);
      expect(rows[0]!.categoryId).toBe(groceries.id);
      expect(rows[0]!.matchedAmount).toBe(10);
      expect(rows[0]!.matchedRefAmount).toBe(10);
      expect(summary.expense).toBe(10);
    });

    it('drops only the split carrying an excluded tag', async () => {
      const { home, tx } = await seedSharedGroceries();

      const { rows, summary } = await expectRowsAddUpToSummary({ filters: { excludedTagIds: [home.id] } });

      expect(rows.map((row) => row.id)).toEqual([tx.id]);
      expect(rows[0]!.matchedAmount).toBe(24.38);
      expect(summary.expense).toBe(24.38);
    });

    it('drops the whole transaction when the excluded tag sits on the transaction', async () => {
      const { sh, tx } = await seedSharedGroceries();
      await helpers.addTransactionsToTag({ tagId: sh.id, transactionIds: [tx.id], raw: true });

      const { rows } = await expectRowsAddUpToSummary({ filters: { excludedTagIds: [sh.id] } });

      expect(rows).toEqual([]);
    });

    it('applies a tag and a category filter to the same split', async () => {
      const { groceries, household, sh, home } = await seedSharedGroceries();

      const shHousehold = await expectRowsAddUpToSummary({ filters: { tagIds: [sh.id], categoryIds: [household.id] } });
      expect(shHousehold.rows[0]!.matchedAmount).toBe(2.5);
      expect(shHousehold.summary.expense).toBe(2.5);

      // `home` sits on the household split only, so no single part is both `home` and groceries.
      const homeGroceries = await expectRowsAddUpToSummary({
        filters: { tagIds: [home.id], categoryIds: [groceries.id] },
      });
      expect(homeGroceries.rows).toEqual([]);
      expect(homeGroceries.summary.count).toBe(0);
    });

    it('matches the untagged part under the blank tag filter and leaves fully tagged splits out', async () => {
      const { account, groceries, household, home, tx } = await seedSharedGroceries();
      // Split entirely into one tagged part: no untagged part and no part left on its main category.
      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 5,
          categoryId: groceries.id,
          splits: [{ categoryId: household.id, amount: 5, tagIds: [home.id] }],
        }),
        raw: true,
      });

      const blank = await expectRowsAddUpToSummary({ filters: { tagIds: [BLANK_FILTER_VALUE] } });
      expect(blank.rows.map((row) => row.id)).toEqual([tx.id]);
      expect(blank.rows[0]!.matchedAmount).toBe(16.88);

      const byMainCategory = await expectRowsAddUpToSummary({ filters: { categoryIds: [groceries.id] } });
      expect(byMainCategory.rows.map((row) => row.id)).toEqual([tx.id]);
      expect(byMainCategory.rows[0]!.matchedAmount).toBe(24.38);
    });

    it('leaves the matched share null without a category or tag filter and on unsplit rows', async () => {
      const { account, sh, tx } = await seedSharedGroceries();
      const [plain] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({ accountId: account.id, amount: 4, tagIds: [sh.id] }),
        raw: true,
      });

      const unfiltered = await listRows();
      expect(unfiltered.find((row) => row.id === tx.id)!.matchedAmount).toBeNull();

      const { rows, summary } = await expectRowsAddUpToSummary({ filters: { tagIds: [sh.id] } });
      const plainRow = rows.find((row) => row.id === plain!.id)!;
      expect(plainRow.matchedAmount).toBeNull();
      expect(plainRow.matchedRefAmount).toBeNull();
      expect(summary.expense).toBe(14);
    });

    it('returns nothing when no transaction carries the filtered tag', async () => {
      await seedSharedGroceries();
      const unused = await helpers.createTag({ payload: { name: 'unused', color: '#000000' }, raw: true });

      const { rows, summary } = await expectRowsAddUpToSummary({ filters: { tagIds: [unused.id] } });

      expect(rows).toEqual([]);
      expect(summary).toEqual({ count: 0, income: 0, expense: 0, net: 0, transfers: 0 });
    });

    it('gives every part the tag of a transaction whose splits carry no tags of their own', async () => {
      const account = await helpers.createAccount({ raw: true });
      const [food, travel, fuel] = await Promise.all([
        helpers.addCustomCategory({ name: 'Food', color: '#00AA00', raw: true }),
        helpers.addCustomCategory({ name: 'Travel', color: '#0000AA', raw: true }),
        helpers.addCustomCategory({ name: 'Fuel', color: '#AA0000', raw: true }),
      ]);
      const trip = await helpers.createTag({ payload: { name: 'trip', color: '#ff0000' }, raw: true });
      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          categoryId: food.id,
          splits: [
            { categoryId: travel.id, amount: 30 },
            { categoryId: fuel.id, amount: 20 },
          ],
        }),
        raw: true,
      });
      await helpers.addTransactionsToTag({ tagId: trip.id, transactionIds: [tx!.id], raw: true });

      const tagged = await expectRowsAddUpToSummary({ filters: { tagIds: [trip.id] } });
      expect(tagged.rows.map((row) => row.id)).toEqual([tx!.id]);
      expect(tagged.rows[0]!.matchedAmount).toBe(100);
      expect(tagged.summary.expense).toBe(100);

      const blank = await expectRowsAddUpToSummary({ filters: { tagIds: [BLANK_FILTER_VALUE] } });
      expect(blank.rows).toEqual([]);

      const travelPart = await expectRowsAddUpToSummary({ filters: { tagIds: [trip.id], categoryIds: [travel.id] } });
      expect(travelPart.rows[0]!.matchedAmount).toBe(30);
      expect(travelPart.summary.expense).toBe(30);
    });

    it('reports the matched share in the transaction currency and its ref share in the base currency', async () => {
      const { account } = await helpers.createAccountWithNewCurrency({ currency: 'USD' });
      const [food, travel] = await Promise.all([
        helpers.addCustomCategory({ name: 'Food', color: '#00AA00', raw: true }),
        helpers.addCustomCategory({ name: 'Travel', color: '#0000AA', raw: true }),
      ]);
      const trip = await helpers.createTag({ payload: { name: 'trip', color: '#ff0000' }, raw: true });
      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          categoryId: food.id,
          splits: [{ categoryId: travel.id, amount: 30, tagIds: [trip.id] }],
        }),
        raw: true,
      });
      const split = (await helpers.getTransactionById({ id: tx!.id, raw: true }))!.splits![0]!;

      const { rows } = await expectRowsAddUpToSummary({ filters: { tagIds: [trip.id] } });

      expect(rows[0]!.matchedAmount).toBe(30);
      expect(rows[0]!.matchedRefAmount).toBe(split.refAmount);
      expect(split.refAmount).not.toBe(30);
    });

    it('finds a transaction by the name of a tag on one of its splits', async () => {
      const { account, groceries, tx } = await seedSharedGroceries();
      const marker = await helpers.createTag({ payload: { name: 'zzsplitmarker', color: '#123456' }, raw: true });
      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({ accountId: account.id, amount: 3, categoryId: groceries.id }),
        raw: true,
      });
      await helpers.updateTransaction({
        id: tx.id,
        payload: {
          splits: [{ categoryId: groceries.id, amount: 7.5, tagIds: [marker.id] }],
        },
        raw: true,
      });

      const rows = await listRows({ search: 'zzsplitmarker' });

      expect(rows.map((row) => row.id)).toEqual([tx.id]);
    });
  });

  describe('writing split tags', () => {
    it('returns each split with its tags, including a split on the main category', async () => {
      const { groceries, household, sh, home, tx } = await seedSharedGroceries();

      const fetched = await helpers.getTransactionById({ id: tx.id, raw: true });
      const byCategory = new Map(fetched!.splits!.map((split) => [split.categoryId, split]));

      expect(fetched!.categoryId).toBe(groceries.id);
      expect(byCategory.get(groceries.id)!.tags).toEqual([
        { id: sh.id, name: sh.name, color: sh.color, icon: sh.icon },
      ]);
      expect(
        byCategory
          .get(household.id)!
          .tags!.map((tag) => tag.id)
          .toSorted(),
      ).toEqual([sh.id, home.id].toSorted());
    });

    it('keeps the tags of a resent split without tagIds and clears them on an empty list', async () => {
      const { groceries, household, sh, tx } = await seedSharedGroceries();

      await helpers.updateTransaction({
        id: tx.id,
        payload: {
          splits: [
            { categoryId: groceries.id, amount: 8 },
            { categoryId: household.id, amount: 2.5, tagIds: [] },
          ],
        },
        raw: true,
      });

      const fetched = await helpers.getTransactionById({ id: tx.id, raw: true });
      const byCategory = new Map(fetched!.splits!.map((split) => [split.categoryId, split]));
      expect(byCategory.get(groceries.id)!.amount).toBe(8);
      expect(byCategory.get(groceries.id)!.tags!.map((tag) => tag.id)).toEqual([sh.id]);
      expect(byCategory.get(household.id)!.tags).toEqual([]);
    });

    it('gives a new split without tagIds no tags', async () => {
      const { groceries, sh, tx } = await seedSharedGroceries();
      const travel = await helpers.addCustomCategory({ name: 'Travel', color: '#AA0000', raw: true });

      await helpers.updateTransaction({
        id: tx.id,
        payload: {
          splits: [
            { categoryId: groceries.id, amount: 7.5 },
            { categoryId: travel.id, amount: 1 },
          ],
        },
        raw: true,
      });

      const fetched = await helpers.getTransactionById({ id: tx.id, raw: true });
      const byCategory = new Map(fetched!.splits!.map((split) => [split.categoryId, split]));
      expect(byCategory.get(groceries.id)!.tags!.map((tag) => tag.id)).toEqual([sh.id]);
      expect(byCategory.get(travel.id)!.tags).toEqual([]);
    });

    it('gives the absorbing split the tags of both when a deleted category folds into it', async () => {
      const { groceries, household, sh, home, tx } = await seedSharedGroceries();

      const response = await helpers.deleteCustomCategory({
        categoryId: household.id,
        replaceWithCategoryId: groceries.id,
        raw: false,
      });

      expect(response.statusCode).toBe(200);
      const fetched = await helpers.getTransactionById({ id: tx.id, raw: true });
      expect(fetched!.splits).toHaveLength(1);
      expect(fetched!.splits![0]!.amount).toBe(10);
      expect(fetched!.splits![0]!.tags!.map((tag) => tag.id).toSorted()).toEqual([sh.id, home.id].toSorted());
    });

    it('rejects a split tag that belongs to another user', async () => {
      const { groceries, tx } = await seedSharedGroceries();
      const other = await helpers.signUpSecondUser();
      const foreignTag = await helpers.asUser({
        cookies: other.cookies,
        fn: () => helpers.createTag({ payload: { name: 'theirs', color: '#abcdef' }, raw: true }),
      });

      const res = await helpers.updateTransaction({
        id: tx.id,
        payload: { splits: [{ categoryId: groceries.id, amount: 7.5, tagIds: [foreignTag.id] }] },
      });

      expect(res.statusCode).toBe(422);
      const fetched = await helpers.getTransactionById({ id: tx.id, raw: true });
      expect(fetched!.splits).toHaveLength(2);
    });

    it('rejects split tagIds that are not ids', async () => {
      const { groceries, tx } = await seedSharedGroceries();

      const res = await helpers.updateTransaction({
        id: tx.id,
        payload: { splits: [{ categoryId: groceries.id, amount: 7.5, tagIds: ['sh'] }] },
      });

      expect(res.statusCode).toBe(422);
    });
  });
});
