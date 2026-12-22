import {
  type RecordId,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_PERIOD_STATUSES,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { addMonths, format } from 'date-fns';

const createTag = ({ name }: { name: string }) => helpers.createTag({ payload: { name, color: '#123456' }, raw: true });

const createPayee = ({ name }: { name: string }) =>
  helpers.createPayee({ payload: helpers.buildPayeePayload({ name }), raw: true });

const tagIdsOfTransaction = async ({ transactionId }: { transactionId: string }) => {
  const list = await helpers.getTransactions({ raw: true });
  return (list.find((tx) => tx.id === transactionId)?.tags ?? []).map((tag) => tag.id).toSorted();
};

const payeeIdOfTransaction = async ({ transactionId }: { transactionId: string }) => {
  const tx = await helpers.getTransactionById({ id: transactionId, raw: true });
  return tx?.payeeId ?? null;
};

const payeeRule = ({ payeeId }: { payeeId: RecordId }) => ({
  field: 'payeeId' as const,
  operator: 'equals' as const,
  value: payeeId,
});

const linkedTxIds = async ({ subscriptionId }: { subscriptionId: RecordId }) =>
  (await helpers.getSubscriptionById({ id: subscriptionId, raw: true })).transactions.map((t) => t.id);

const createRow = async ({ accountId, payeeId }: { accountId: RecordId; payeeId?: RecordId }) => {
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId,
      amount: 20,
      transactionType: TRANSACTION_TYPES.expense,
      ...(payeeId ? { payeeId } : {}),
    }),
    raw: true,
  });
  return tx;
};

const createRuleSubscription = ({ name, rules }: { name: string; rules: Record<string, unknown>[] }) =>
  helpers.createSubscription({
    name,
    expectedAmount: 10,
    expectedCurrencyCode: global.BASE_CURRENCY.code,
    frequency: SUBSCRIPTION_FREQUENCIES.monthly,
    startDate: '2025-01-01',
    matchingRules: { rules },
    raw: true,
  });

const rulesOf = async ({ id }: { id: RecordId }) =>
  (await helpers.getSubscriptionById({ id, raw: true })).matchingRules.rules;

function futureDate({ monthsAhead, day }: { monthsAhead: number; day: number }): string {
  const d = addMonths(new Date(), monthsAhead);
  d.setDate(day);
  return format(d, 'yyyy-MM-dd');
}

describe('Subscription payee & tags', () => {
  describe('Create / update', () => {
    it('creates a subscription with payeeId and tagIds and returns them', async () => {
      const [payee, tagA, tagB] = await Promise.all([
        createPayee({ name: 'Netflix Inc' }),
        createTag({ name: 'Streaming' }),
        createTag({ name: 'Fun' }),
      ]);

      const sub = await helpers.createSubscription({
        name: 'Netflix',
        expectedAmount: 15.99,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: payee.id,
        tagIds: [tagA.id, tagB.id],
        raw: true,
      });

      expect(sub.payeeId).toBe(payee.id);
      expect(sub.tagIds.toSorted()).toEqual([tagA.id, tagB.id].toSorted());

      const detail = await helpers.getSubscriptionById({ id: sub.id, raw: true });
      expect(detail.payeeId).toBe(payee.id);
      expect(detail.tagIds.toSorted()).toEqual([tagA.id, tagB.id].toSorted());

      const list = await helpers.getSubscriptions({ raw: true });
      const listed = list.find((item) => item.id === sub.id);
      expect(listed?.payeeId).toBe(payee.id);
      expect((listed?.tagIds ?? []).toSorted()).toEqual([tagA.id, tagB.id].toSorted());
    });

    it('replaces then clears the tag set on update without restamping linked transactions', async () => {
      const [account, payee, tagA, tagB] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Spotify AB' }),
        createTag({ name: 'Old' }),
        createTag({ name: 'New' }),
      ]);

      const sub = await helpers.createSubscription({
        name: 'Spotify',
        expectedAmount: 9.99,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: payee.id,
        tagIds: [tagA.id],
        raw: true,
      });

      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 999,
          transactionType: TRANSACTION_TYPES.expense,
        }),
        raw: true,
      });
      await helpers.linkTransactionsToSubscription({ id: sub.id, transactionIds: [tx.id], raw: true });

      const updated = await helpers.updateSubscription({ id: sub.id, tagIds: [tagB.id], raw: true });
      expect(updated.tagIds).toEqual([tagB.id]);

      const afterReplace = await helpers.getSubscriptionById({ id: sub.id, raw: true });
      expect(afterReplace.tagIds).toEqual([tagB.id]);
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([tagA.id]);

      await helpers.updateSubscription({ id: sub.id, tagIds: [], raw: true });

      const afterClear = await helpers.getSubscriptionById({ id: sub.id, raw: true });
      expect(afterClear.tagIds).toEqual([]);
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([tagA.id]);
    }, 60_000);

    it('rejects a payeeId and tagIds that do not belong to the user', async () => {
      const bogusPayee = await helpers.createSubscription({
        name: 'Bogus payee',
        expectedAmount: 5,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: generateRandomRecordId(),
      });
      expect(bogusPayee.statusCode).toBe(404);

      const tag = await createTag({ name: 'Mine' });
      const bogusTags = await helpers.createSubscription({
        name: 'Bogus tags',
        expectedAmount: 5,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        tagIds: [tag.id, generateRandomRecordId()],
      });
      expect(bogusTags.statusCode).toBe(422);
    });
  });

  describe('Stamping on auto-match', () => {
    it('stamps the payee and tags onto a rule-matched transaction', async () => {
      const [account, payee, tag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Netflix Inc' }),
        createTag({ name: 'Streaming' }),
      ]);

      await helpers.createSubscription({
        name: 'Netflix',
        expectedAmount: 15.99,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: payee.id,
        tagIds: [tag.id],
        matchingRules: {
          rules: [{ field: 'note', operator: 'contains_any', value: ['netflix'] }],
        },
        raw: true,
      });

      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 1599,
          note: 'Netflix monthly payment',
          transactionType: TRANSACTION_TYPES.expense,
        }),
        raw: true,
      });

      expect(await payeeIdOfTransaction({ transactionId: tx.id })).toBe(payee.id);
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([tag.id]);
    });

    it('keeps a payee the transaction already carries and still merges the tags', async () => {
      const [account, subPayee, txPayee, tag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Netflix Inc' }),
        createPayee({ name: 'Some Other Shop' }),
        createTag({ name: 'Streaming' }),
      ]);

      await helpers.createSubscription({
        name: 'Netflix',
        expectedAmount: 15.99,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: subPayee.id,
        tagIds: [tag.id],
        matchingRules: {
          rules: [{ field: 'note', operator: 'contains_any', value: ['netflix'] }],
        },
        raw: true,
      });

      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 1599,
          note: 'Netflix monthly payment',
          transactionType: TRANSACTION_TYPES.expense,
          payeeId: txPayee.id,
        }),
        raw: true,
      });

      expect(await payeeIdOfTransaction({ transactionId: tx.id })).toBe(txPayee.id);
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([tag.id]);
    });

    it('leaves a cleared-payee transaction unstamped and still merges the tags', async () => {
      const [account, subPayee, txPayee, tag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Netflix Inc' }),
        createPayee({ name: 'Some Other Shop' }),
        createTag({ name: 'Streaming' }),
      ]);

      await helpers.createSubscription({
        name: 'Netflix',
        expectedAmount: 15.99,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: subPayee.id,
        tagIds: [tag.id],
        matchingRules: {
          rules: [{ field: 'note', operator: 'contains_any', value: ['netflix'] }],
        },
        raw: true,
      });

      // A transaction created without a note can't match, so the payee can be
      // set and cleared (leaving payeeLocked=true) before the match runs.
      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 1599,
          transactionType: TRANSACTION_TYPES.expense,
        }),
        raw: true,
      });

      await helpers.bulkUpdateTransactions({
        payload: { transactionIds: [tx.id], payeeId: txPayee.id },
        raw: true,
      });
      await helpers.bulkUpdateTransactions({
        payload: { transactionIds: [tx.id], payeeId: null },
        raw: true,
      });

      const beforeLink = await helpers.getTransactionById({ id: tx.id, raw: true });
      expect(beforeLink?.payeeId).toBeNull();
      expect(beforeLink?.payeeLocked).toBe(true);

      const sub = (await helpers.getSubscriptions({ raw: true })).find((item) => item.name === 'Netflix')!;
      await helpers.linkTransactionsToSubscription({ id: sub.id, transactionIds: [tx.id], raw: true });

      // payeeLocked means the user cleared the payee on purpose, so the subscription defers.
      expect(await payeeIdOfTransaction({ transactionId: tx.id })).toBeNull();
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([tag.id]);
    });

    it('leaves an unmatched transaction untouched', async () => {
      const [account, payee, tag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Netflix Inc' }),
        createTag({ name: 'Streaming' }),
      ]);

      await helpers.createSubscription({
        name: 'Netflix',
        expectedAmount: 15.99,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: payee.id,
        tagIds: [tag.id],
        matchingRules: {
          rules: [{ field: 'note', operator: 'contains_any', value: ['netflix'] }],
        },
        raw: true,
      });

      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 1599,
          note: 'Spotify premium',
          transactionType: TRANSACTION_TYPES.expense,
        }),
        raw: true,
      });

      expect(await payeeIdOfTransaction({ transactionId: tx.id })).toBeNull();
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([]);
    });
  });

  describe('Stamping on manual link', () => {
    it('stamps the payee and tags onto a manually linked transaction', async () => {
      const [account, payee, tag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Gym Ltd' }),
        createTag({ name: 'Health' }),
      ]);

      const sub = await helpers.createSubscription({
        name: 'Gym',
        expectedAmount: 30,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: payee.id,
        tagIds: [tag.id],
        raw: true,
      });

      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 3000,
          transactionType: TRANSACTION_TYPES.expense,
        }),
        raw: true,
      });

      await helpers.linkTransactionsToSubscription({ id: sub.id, transactionIds: [tx.id], raw: true });

      expect(await payeeIdOfTransaction({ transactionId: tx.id })).toBe(payee.id);
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([tag.id]);
    });

    it('keeps the transaction payee and merges tags additively on manual link', async () => {
      const [account, subPayee, txPayee, subTag, txTag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Gym Ltd' }),
        createPayee({ name: 'Corner Shop' }),
        createTag({ name: 'Health' }),
        createTag({ name: 'Manual' }),
      ]);

      const sub = await helpers.createSubscription({
        name: 'Gym',
        expectedAmount: 30,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: subPayee.id,
        tagIds: [subTag.id],
        raw: true,
      });

      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 3000,
          transactionType: TRANSACTION_TYPES.expense,
          payeeId: txPayee.id,
          tagIds: [txTag.id],
        }),
        raw: true,
      });

      await helpers.linkTransactionsToSubscription({ id: sub.id, transactionIds: [tx.id], raw: true });

      expect(await payeeIdOfTransaction({ transactionId: tx.id })).toBe(txPayee.id);
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([subTag.id, txTag.id].toSorted());
    });

    it('is idempotent across unlink and re-link', async () => {
      const [account, payee, tag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Gym Ltd' }),
        createTag({ name: 'Health' }),
      ]);

      const sub = await helpers.createSubscription({
        name: 'Gym',
        expectedAmount: 30,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: payee.id,
        tagIds: [tag.id],
        raw: true,
      });

      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 3000,
          transactionType: TRANSACTION_TYPES.expense,
        }),
        raw: true,
      });

      await helpers.linkTransactionsToSubscription({ id: sub.id, transactionIds: [tx.id], raw: true });
      await helpers.unlinkTransactionsFromSubscription({ id: sub.id, transactionIds: [tx.id], raw: true });
      const reLink = await helpers.linkTransactionsToSubscription({
        id: sub.id,
        transactionIds: [tx.id],
        raw: true,
      });

      expect(reLink.linked).toBe(1);
      expect(await payeeIdOfTransaction({ transactionId: tx.id })).toBe(payee.id);
      expect(await tagIdsOfTransaction({ transactionId: tx.id })).toEqual([tag.id]);
    });
  });

  describe('Payee matching rule', () => {
    it('validates, suggests, matches, re-matches on edit and follows payee merge and delete', async () => {
      const [account, gym, shop, source, target, deleted, bulkDeleted, bulkDeletedUnused, untouched] =
        await Promise.all([
          helpers.createAccount({ raw: true }),
          createPayee({ name: 'Gym Ltd' }),
          createPayee({ name: 'Corner Shop' }),
          createPayee({ name: 'Netflix Old' }),
          createPayee({ name: 'Netflix' }),
          createPayee({ name: 'Gone Shop' }),
          createPayee({ name: 'Bulk Gone Shop' }),
          createPayee({ name: 'Bulk Gone Unused' }),
          createPayee({ name: 'Kept Shop' }),
        ]);

      const foreignRules = { rules: [payeeRule({ payeeId: generateRandomRecordId() })] };
      const foreignCreate = await helpers.createSubscription({
        name: 'Gym',
        expectedAmount: 20,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        matchingRules: foreignRules,
      });
      expect(foreignCreate.statusCode).toBe(404);

      const pastGymRow = await createRow({ accountId: account.id, payeeId: gym.id });
      const pastShopRow = await createRow({ accountId: account.id, payeeId: shop.id });

      const sub = await createRuleSubscription({ name: 'Gym', rules: [payeeRule({ payeeId: gym.id })] });

      const foreignUpdate = await helpers.updateSubscription({ id: sub.id, matchingRules: foreignRules });
      expect(foreignUpdate.statusCode).toBe(404);

      const suggested = (await helpers.getSuggestedMatches({ id: sub.id, raw: true })).map((s) => s.id);
      expect(suggested).toContain(pastGymRow.id);
      expect(suggested).not.toContain(pastShopRow.id);

      const gymRow = await createRow({ accountId: account.id, payeeId: gym.id });
      const shopRow = await createRow({ accountId: account.id, payeeId: shop.id });
      const noPayeeRow = await createRow({ accountId: account.id });

      let linked = await linkedTxIds({ subscriptionId: sub.id });
      expect(linked).toContain(gymRow.id);
      expect(linked).not.toContain(shopRow.id);
      expect(linked).not.toContain(noPayeeRow.id);

      await helpers.updateTransaction({ id: shopRow.id, payload: { payeeId: gym.id }, raw: true });
      await helpers.updateTransaction({ id: noPayeeRow.id, payload: { payeeId: gym.id }, raw: true });

      linked = await linkedTxIds({ subscriptionId: sub.id });
      expect(linked).toContain(shopRow.id);
      expect(linked).toContain(noPayeeRow.id);

      const noteRule = { field: 'note', operator: 'contains_any', value: ['netflix'] };
      const mergedByColumn = await helpers.createSubscription({
        name: 'Netflix column',
        expectedAmount: 15.99,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: '2025-01-01',
        payeeId: source.id,
        raw: true,
      });
      const merged = await createRuleSubscription({
        name: 'Merged',
        rules: [noteRule, payeeRule({ payeeId: source.id })],
      });
      const singleDelete = await createRuleSubscription({
        name: 'Single delete',
        rules: [noteRule, payeeRule({ payeeId: deleted.id })],
      });
      const bulkDelete = await createRuleSubscription({
        name: 'Bulk delete',
        rules: [payeeRule({ payeeId: bulkDeleted.id })],
      });
      const unrelated = await createRuleSubscription({
        name: 'Unrelated',
        rules: [noteRule, payeeRule({ payeeId: untouched.id })],
      });
      // Inactive subscriptions keep their rules valid too.
      await helpers.updateSubscription({ id: bulkDelete.id, isActive: false, raw: true });

      await helpers.mergePayees({ sourceId: source.id, targetId: target.id, raw: true });
      await helpers.deletePayee({ id: deleted.id, raw: true });
      await helpers.bulkDeletePayees({ ids: [bulkDeleted.id, bulkDeletedUnused.id], raw: true });

      expect((await helpers.getSubscriptionById({ id: mergedByColumn.id, raw: true })).payeeId).toBe(target.id);
      expect(await rulesOf({ id: merged.id })).toEqual([noteRule, payeeRule({ payeeId: target.id })]);
      // Rules are ANDed, so a deleted payee turns matching off instead of widening the rest.
      expect(await rulesOf({ id: singleDelete.id })).toEqual([]);
      expect(await rulesOf({ id: bulkDelete.id })).toEqual([]);
      expect(await rulesOf({ id: unrelated.id })).toEqual([noteRule, payeeRule({ payeeId: untouched.id })]);
      expect(await rulesOf({ id: sub.id })).toEqual([payeeRule({ payeeId: gym.id })]);
    });
  });

  describe('Stamping on mark-period-paid', () => {
    it('carries the payee and tags onto the transaction it creates', async () => {
      const [account, payee, tag] = await Promise.all([
        helpers.createAccount({ raw: true }),
        createPayee({ name: 'Electric Co' }),
        createTag({ name: 'Utilities' }),
      ]);

      const sub = await helpers.createSubscription({
        name: 'Electricity',
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: futureDate({ monthsAhead: 1, day: 1 }),
        dueDate: futureDate({ monthsAhead: 1, day: 1 }),
        accountId: account.id,
        categoryId: global.DEFAULT_CATEGORY_ID,
        expectedAmount: 20,
        expectedCurrencyCode: global.BASE_CURRENCY.code,
        payeeId: payee.id,
        tagIds: [tag.id],
        raw: true,
      });

      const detail = await helpers.getSubscriptionById({ id: sub.id, raw: true });
      const upcoming = detail.periods.find((p) => p.status === SUBSCRIPTION_PERIOD_STATUSES.upcoming);
      expect(upcoming).toBeDefined();

      const period = await helpers.markSubscriptionPeriodPaid({
        id: sub.id,
        periodId: upcoming!.id,
        createTransaction: true,
        raw: true,
      });

      expect(period.transactionId).toBeTruthy();
      expect(await payeeIdOfTransaction({ transactionId: period.transactionId! })).toBe(payee.id);
      expect(await tagIdsOfTransaction({ transactionId: period.transactionId! })).toEqual([tag.id]);
    });
  });
});
