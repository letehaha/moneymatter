import {
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  API_ERROR_CODES,
  asDecimal,
  type RecordId,
  REVIEW_ITEM_TYPE,
  type ReviewItemType,
  type ReviewSaveBody,
  type ReviewSettings,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  VEHICLE_CLASS,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it, jest } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import Accounts from '@models/accounts.model';
import ReviewItems from '@models/review-items.model';
import type { TransactionApiResponse } from '@root/serializers/transactions.serializer';
import type { LunchFlowApiTransaction } from '@services/bank-data-providers/lunchflow/types';
import * as helpers from '@tests/helpers';
import type { ErrorResponse } from '@tests/helpers/common';
import * as mcpHelpers from '@tests/helpers/mcp';
import { getLunchFlowBalanceMock, getLunchFlowTransactionsMock } from '@tests/mocks/lunchflow/mock-api';
import { format, subDays } from 'date-fns';

const feedRow = ({
  merchant,
  amount,
  daysAgo = 0,
}: {
  merchant: string;
  amount: number;
  daysAgo?: number;
}): LunchFlowApiTransaction => ({
  id: generateRandomRecordId(),
  accountId: 1001,
  amount: asDecimal(amount),
  currency: 'USD',
  date: subDays(new Date(), daysAgo).toISOString(),
  merchant,
  description: merchant,
  isPending: false,
});

const mockFeed = ({ transactions }: { transactions: LunchFlowApiTransaction[] }) =>
  global.mswMockServer.use(
    getLunchFlowTransactionsMock({ response: { transactions, total: transactions.length } }),
    getLunchFlowBalanceMock(),
  );

/** `history` arrives with the connection itself, `transactions` with a sync two months later. */
const connectAndSync = async ({
  history = [],
  transactions,
}: {
  history?: LunchFlowApiTransaction[];
  transactions: LunchFlowApiTransaction[];
}) => {
  const { connectionId } = await helpers.lunchflow.pair();
  mockFeed({ transactions: history });
  const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
  const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: [accounts[0]!.externalId],
    raw: true,
  });
  const accountId = syncedAccounts[0]!.id;
  expect(await queue()).toEqual([]);

  const account = (await Accounts.findByPk(accountId))!;
  const { balanceHistory } = account.externalData!;
  await account.update({
    externalData: {
      ...account.externalData,
      balanceHistory: { ...balanceHistory!, connectedAt: subDays(new Date(), 60).toISOString() },
    },
  });
  const sync = async (rows: LunchFlowApiTransaction[]) => {
    mockFeed({ transactions: [...history, ...rows] });
    await helpers.bankDataProviders.syncTransactionsForAccount({ connectionId, accountId, raw: true });
  };
  await sync(transactions);
  return { sync };
};

/** Item types per transaction note or payee name, in the order the endpoint returns the entries. */
const queue = async (params: { type?: ReviewItemType; limit?: number; offset?: number } = {}) =>
  (await helpers.getReviewEntries({ ...params, raw: true })).map((entry) => [
    entry.kind === 'transaction' ? entry.transaction.note : `payee: ${entry.payee.name}`,
    entry.items.map((item) => item.type).toSorted(),
  ]);

const entryOf = async ({ note }: { note: string }) => {
  const entries = await helpers.getReviewEntries({ raw: true });
  const entry = entries.find((row) => row.kind === 'transaction' && row.transaction.note === note);
  if (entry?.kind !== 'transaction') throw new Error(`No review entry for "${note}"`);
  return entry;
};

const save = ({ items, ...payload }: { items: { id: RecordId }[] } & Omit<ReviewSaveBody, 'itemIds'>) =>
  helpers.saveReviewAnswers({ payload: { itemIds: items.map(({ id }) => id), ...payload } });

const { newPayee, uncategorized, missingTags, assetPayment, transferMatch, syncedTransaction } = REVIEW_ITEM_TYPE;

describe('Review queue', () => {
  it('fills from a bank sync, clears as rows are fixed elsewhere, and stays private and dismissible', async () => {
    expect(await queue()).toEqual([]);
    expect(await helpers.getReviewSubjectIds({ raw: true })).toEqual([]);
    expect(await helpers.getReviewSummary({ raw: true })).toEqual({
      total: 0,
      byType: {
        [newPayee]: 0,
        [uncategorized]: 0,
        [missingTags]: 0,
        [assetPayment]: 0,
        [transferMatch]: 0,
        [syncedTransaction]: 0,
      },
    });

    const [need, want, travel] = await Promise.all(
      ['need', 'want', 'travel'].map((name) =>
        helpers.createTag({ payload: helpers.buildTagPayload({ name }), raw: true }),
      ),
    );
    await helpers.patchUserSettings({
      patch: { review: { checkBankSync: true, requiredTagIds: [need!.id, want!.id] } },
      raw: true,
    });

    const transactions = [
      feedRow({ merchant: 'Coffee', amount: -5 }),
      feedRow({ merchant: 'Salary', amount: 900, daysAgo: 1 }),
      feedRow({ merchant: 'Corner Shop', amount: -20, daysAgo: 2 }),
      feedRow({ merchant: 'Corner Shop', amount: -30, daysAgo: 3 }),
      feedRow({ merchant: 'Old rent', amount: -700, daysAgo: 40 }),
      feedRow({ merchant: 'Old gym', amount: -15, daysAgo: 41 }),
      feedRow({ merchant: 'Old gym', amount: -15, daysAgo: 42 }),
    ];
    // Loaded with the connection a few days back, so neither the rows nor their payee are news.
    const history = [1, 2].map((daysAgo) => feedRow({ merchant: 'Old habit', amount: -8, daysAgo }));
    const { sync } = await connectAndSync({ history, transactions });

    const expense = [missingTags, syncedTransaction, uncategorized];
    const full = await queue();
    // The payee is stamped "now" by the server, so its place among today's rows is not fixed.
    expect(full.filter(([name]) => name !== 'payee: Corner Shop')).toEqual([
      ['Coffee', expense],
      ['Salary', [syncedTransaction, uncategorized]],
      ['Corner Shop', expense],
      ['Corner Shop', expense],
    ]);
    expect(full).toContainEqual(['payee: Corner Shop', [newPayee]]);
    // One id per entry, however many items it has, and payees count too.
    const entryIds = (await helpers.getReviewEntries({ raw: true })).map((entry) =>
      entry.kind === 'transaction' ? entry.transaction.id : entry.payee.id,
    );
    expect((await helpers.getReviewSubjectIds({ raw: true })).toSorted()).toEqual(entryIds.toSorted());
    expect(await helpers.getReviewSummary({ raw: true })).toEqual({
      total: 5,
      byType: {
        [newPayee]: 1,
        [uncategorized]: 4,
        [missingTags]: 3,
        [assetPayment]: 0,
        [transferMatch]: 0,
        [syncedTransaction]: 4,
      },
    });

    // A type filter picks entries, and each still lists everything it needs.
    expect(await queue({ type: newPayee })).toEqual([['payee: Corner Shop', [newPayee]]]);
    expect(await queue({ type: missingTags, limit: 1, offset: 1 })).toEqual([['Corner Shop', expense]]);

    const coffee = await entryOf({ note: 'Coffee' });
    const itemId = coffee.items[0]!.id;
    expect({
      unknownType: (await helpers.getReviewEntries({ type: 'nope' as ReviewItemType })).statusCode,
      oversizedPage: (await helpers.getReviewEntries({ limit: 101 })).statusCode,
      noItems: (await helpers.dismissReviewItems({ payload: { itemIds: [] } })).statusCode,
      noAnswers: (await save({ items: coffee.items, answers: {} })).statusCode,
      missingItem: (await save({ items: [{ id: generateRandomRecordId() }], answers: { payment: 'confirm' } }))
        .statusCode,
      questionNotAsked: (await save({ items: coffee.items, answers: { payment: 'confirm' } })).statusCode,
      tagNotRequired: (await save({ items: coffee.items, answers: { tagId: travel!.id } })).statusCode,
      severalEntries: (
        await save({
          items: [...coffee.items, ...(await entryOf({ note: 'Salary' })).items],
          answers: { tagId: want!.id },
        })
      ).statusCode,
    }).toEqual({
      unknownType: ERROR_CODES.ValidationError,
      oversizedPage: ERROR_CODES.ValidationError,
      noItems: ERROR_CODES.ValidationError,
      noAnswers: ERROR_CODES.ValidationError,
      missingItem: ERROR_CODES.NotFoundError,
      questionNotAsked: ERROR_CODES.NotFoundError,
      tagNotRequired: ERROR_CODES.NotFoundError,
      severalEntries: ERROR_CODES.NotFoundError,
    });

    const stranger = await helpers.provisionSecondUserWithBaseCurrency();
    await helpers.asUser({
      cookies: stranger.cookies,
      fn: async () => {
        expect(await queue()).toEqual([]);
        expect((await helpers.getReviewSummary({ raw: true })).total).toBe(0);
        expect(await helpers.getReviewSubjectIds({ raw: true })).toEqual([]);
        expect(await helpers.dismissReviewItems({ payload: { itemIds: [itemId] }, raw: true })).toEqual({
          dismissedCount: 0,
        });
        const subjectIds = [coffee.transaction.id as RecordId];
        expect(await helpers.dismissReviewItems({ payload: { subjectIds }, raw: true })).toEqual({ dismissedCount: 0 });
        expect(await helpers.dismissReviewItems({ payload: { all: true }, raw: true })).toEqual({ dismissedCount: 0 });
        expect((await save({ items: coffee.items, answers: { tagId: want!.id } })).statusCode).toBe(
          ERROR_CODES.NotFoundError,
        );
      },
    });

    const groceries = await helpers.addCustomCategory({ name: 'Groceries', color: '#112233', raw: true });
    await helpers.updateTransaction({
      id: coffee.transaction.id as RecordId,
      payload: { categoryId: groceries.id },
      raw: true,
    });
    // One closed question refuses the whole save, so the tag question stays open below.
    const stale = { categoryId: await helpers.getUserDefaultCategoryId(), tagId: want!.id };
    expect((await save({ items: coffee.items, answers: stale })).statusCode).toBe(ERROR_CODES.NotFoundError);
    expect((await entryOf({ note: 'Coffee' })).items.map((item) => item.type).toSorted()).toEqual([
      missingTags,
      syncedTransaction,
    ]);
    await helpers.addTransactionsToTag({ tagId: want!.id, transactionIds: [coffee.transaction.id], raw: true });
    const [last, ...rest] = (await entryOf({ note: 'Coffee' })).items;
    expect(rest).toEqual([]);
    expect(last!.type).toBe(syncedTransaction);

    const dismiss = () => helpers.dismissReviewItems({ payload: { itemIds: [last!.id] }, raw: true });
    expect(await dismiss()).toEqual({ dismissedCount: 1 });
    expect(await dismiss()).toEqual({ dismissedCount: 0 });

    const shop = (await helpers.getTransactions({ raw: true })).find(
      (tx) => tx.note === 'Corner Shop' && +tx.amount === 20,
    )!;
    await helpers.updateTransaction({
      id: shop.id,
      payload: { splits: [{ categoryId: groceries.id, amount: 10 }] },
      raw: true,
    });
    expect((await helpers.getReviewSummary({ raw: true })).byType[uncategorized]).toBe(3);
    // Splits that cover the whole amount leave nothing uncategorized, and a tag on one of them counts.
    await helpers.updateTransaction({
      id: shop.id,
      payload: { splits: [{ categoryId: groceries.id, amount: 20, tagIds: [want!.id] }] },
      raw: true,
    });
    expect((await helpers.getReviewSummary({ raw: true })).byType).toMatchObject({
      [uncategorized]: 2,
      [missingTags]: 1,
      [syncedTransaction]: 3,
    });

    const newcomer = feedRow({ merchant: 'Bakery', amount: -3 });
    await sync([...transactions, newcomer]);
    const names = (await queue()).map(([name]) => name);
    expect(names).toContain('Bakery');
    expect(names).not.toContain('Coffee');

    // One answer leaves the other question open. The last one clears the entry.
    const bakery = await entryOf({ note: 'Bakery' });
    expect((await save({ items: bakery.items, answers: { tagId: want!.id } })).statusCode).toBe(200);
    expect(await queue()).toContainEqual(['Bakery', [syncedTransaction, uncategorized]]);
    expect((await save({ items: bakery.items, answers: { categoryId: groceries.id } })).statusCode).toBe(200);
    expect((await queue()).map(([name]) => name)).not.toContain('Bakery');
    expect(await helpers.getTransactionById({ id: bakery.transaction.id, raw: true })).toMatchObject({
      categoryId: groceries.id,
      tags: [{ id: want!.id }],
    });

    // Deleted tags and switched-off checks stop flagging rows that are already queued.
    await Promise.all([need!, want!].map((tag) => helpers.deleteTag({ id: tag.id })));
    await helpers.patchUserSettings({ patch: { review: { checkBankSync: false } }, raw: true });
    expect((await helpers.getReviewSummary({ raw: true })).byType).toMatchObject({
      [uncategorized]: 2,
      [missingTags]: 0,
      [syncedTransaction]: 0,
    });
    const toggle = async (review: ReviewSettings) => {
      await helpers.patchUserSettings({ patch: { review }, raw: true });
      return helpers.getReviewSummary({ raw: true });
    };
    expect((await toggle({ newPayees: false, uncategorized: false })).total).toBe(0);
    expect((await toggle({ newPayees: true })).byType).toMatchObject({ [newPayee]: 1, [uncategorized]: 0 });
    expect((await toggle({ uncategorized: true })).byType).toMatchObject({ [newPayee]: 1, [uncategorized]: 2 });

    await helpers.dismissReviewItems({ payload: { all: true, type: uncategorized }, raw: true });
    expect(await queue()).toEqual([['payee: Corner Shop', [newPayee]]]);

    const payeeEntry = async () => {
      const [entry] = await helpers.getReviewEntries({ type: newPayee, raw: true });
      if (entry?.kind !== 'payee') throw new Error('Expected the payee entry');
      return entry;
    };
    // The default category can be set without deciding on the payee.
    const { items, payee } = await payeeEntry();
    expect((await save({ items, answers: { categoryId: groceries.id } })).statusCode).toBe(200);
    expect((await helpers.getPayeeById({ id: payee.id, raw: true })).defaultCategoryId).toBe(groceries.id);
    expect(await queue()).toEqual([['payee: Corner Shop', [newPayee]]]);
    expect((await save({ items, answers: { payee: 'reject' } })).statusCode).toBe(200);
    expect(await queue()).toEqual([]);
    expect((await helpers.getPayeeById({ id: payee.id })).statusCode).toBe(ERROR_CODES.NotFoundError);

    // A rejected payee never returns. A confirmed one stays, with the category chosen along with it.
    const repeats = [feedRow({ merchant: 'Corner Shop', amount: -25 }), feedRow({ merchant: 'Bakery', amount: -4 })];
    await sync([...transactions, newcomer, ...repeats]);
    expect(await queue({ type: newPayee })).toEqual([['payee: Bakery', [newPayee]]]);
    const kept = await payeeEntry();
    const keep = { payee: 'confirm', categoryId: groceries.id } as const;
    expect((await save({ items: kept.items, answers: keep })).statusCode).toBe(200);
    expect(await queue({ type: newPayee })).toEqual([]);
    expect((await helpers.getPayeeById({ id: kept.payee.id, raw: true })).defaultCategoryId).toBe(groceries.id);

    // Dismissing a payee entry keeps the payee.
    const kiosk = [-6, -7].map((amount) => feedRow({ merchant: 'Kiosk', amount }));
    await sync([...transactions, newcomer, ...repeats, ...kiosk]);
    expect(await queue({ type: newPayee })).toEqual([['payee: Kiosk', [newPayee]]]);
    const { payee: dismissed } = await payeeEntry();
    await helpers.dismissReviewItems({ payload: { subjectIds: [dismissed.id] }, raw: true });
    expect(await queue({ type: newPayee })).toEqual([]);
    expect((await helpers.getPayeeById({ id: dismissed.id, raw: true })).name).toBe('Kiosk');
  }, 30_000);

  it('suggests loan and vehicle payments and links them only on confirm', async () => {
    const tag = await helpers.createTag({ payload: helpers.buildTagPayload(), raw: true });
    await helpers.patchUserSettings({
      patch: { review: { checkBankSync: true, requiredTagIds: [tag.id] } },
      raw: true,
    });
    const loan = await helpers.createLoan({
      payload: helpers.buildCreateLoanPayload({ initialBalance: 1000, lenderName: 'Chase' }),
      raw: true,
    });
    const car = await helpers.createVehicle({
      name: 'Daily driver',
      currencyCode: global.BASE_CURRENCY.code,
      make: 'Toyota',
      model: 'Corolla',
      year: 2020,
      vehicleClass: VEHICLE_CLASS.sedan,
      purchasePrice: 20_000,
      purchaseDate: '2022-01-01',
      raw: true,
    });
    const volta = await helpers.createLoan({
      payload: helpers.buildCreateLoanPayload({ lenderName: 'Volta Credit', plannedPayment: 0, minPayment: 300 }),
      raw: true,
    });
    const cash = await helpers.createAccount({ raw: true });
    const createPayee = ({ name }: { name: string }) =>
      helpers.createPayee({ payload: helpers.buildPayeePayload({ name }), raw: true });
    const spend = async ({ daysAgo, ...rest }: { daysAgo: number; payeeId: RecordId; linkedAssetId?: RecordId }) => {
      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: cash.id,
          amount: 40,
          time: subDays(new Date(), daysAgo).toISOString(),
          ...rest,
        }),
        raw: true,
      });
      return tx;
    };
    const [fuel, garage, acme] = [
      await createPayee({ name: 'Shell' }),
      await createPayee({ name: 'Garage' }),
      await createPayee({ name: 'Acme Finance' }),
    ];
    await spend({ daysAgo: 5, payeeId: fuel.id, linkedAssetId: car.accountId });
    // The latest row decides, so a payee last left unlinked gets no suggestion.
    await spend({ daysAgo: 10, payeeId: garage.id, linkedAssetId: car.accountId });
    await spend({ daysAgo: 5, payeeId: garage.id });
    // Only this earlier payment tells that Acme Finance collects for Volta Credit.
    const firstPayment = await spend({ daysAgo: 5, payeeId: acme.id });
    await helpers.linkLoanPayments({ id: volta.id, transactionIds: [firstPayment.id], raw: true });

    const transactions = [
      feedRow({ merchant: 'Chase Mortgage', amount: -1100 }),
      feedRow({ merchant: 'Chase refund', amount: 1100 }),
      feedRow({ merchant: 'Chase fee', amount: -5 }),
      feedRow({ merchant: 'Acme Finance', amount: -250 }),
      feedRow({ merchant: 'Garage', amount: -80 }),
      feedRow({ merchant: 'Shell', amount: -55 }),
      feedRow({ merchant: 'Shell', amount: -65, daysAgo: 1 }),
    ];
    const { sync } = await connectAndSync({ transactions });
    // The rows above still wait for an answer, which must not read as "left unlinked".
    transactions.push(feedRow({ merchant: 'Shell', amount: -75 }));
    await sync(transactions);

    const suggestions = async () =>
      (await helpers.getReviewEntries({ type: assetPayment, raw: true })).flatMap(({ items, ...entry }) => {
        const item = items.find((candidate) => candidate.type === assetPayment);
        return entry.kind === 'transaction' && item?.type === assetPayment ? [{ ...entry, item, items }] : [];
      });
    const suggested = await suggestions();
    expect(
      suggested
        .map(({ transaction, item }) => [transaction.note, transaction.amount, item.suggestedAccountId])
        .toSorted((a, b) => Number(b[1]) - Number(a[1])),
    ).toEqual([
      ['Chase Mortgage', 1100, loan.id],
      ['Acme Finance', 250, volta.id],
      ['Shell', 75, car.accountId],
      ['Shell', 65, car.accountId],
      ['Shell', 55, car.accountId],
    ]);

    await helpers.patchUserSettings({ patch: { review: { assetPayments: false } }, raw: true });
    expect((await helpers.getReviewSummary({ raw: true })).byType[assetPayment]).toBe(0);
    await helpers.patchUserSettings({ patch: { review: { assetPayments: true } }, raw: true });

    const suggestionOf = ({ amount }: { amount: number }) =>
      suggested.find((entry) => entry.transaction.amount === amount)!;
    const mortgage = suggestionOf({ amount: 1100 });
    expect(mortgage.transaction.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.not_transfer);

    // The payment is over the 1000 still owed, so it needs a confirmation, and the item survives the refusal.
    const housing = await helpers.addCustomCategory({ name: 'Housing', color: '#112233', raw: true });
    const answers: ReviewSaveBody['answers'] = { payment: 'confirm', categoryId: housing.id, tagId: tag.id };
    const getMortgage = () => helpers.getTransactionById({ id: mortgage.transaction.id, raw: true });
    const refused = await save({ items: mortgage.items, answers });
    expect(refused.statusCode).toBe(ERROR_CODES.ValidationError);
    expect((refused.body.response as unknown as ErrorResponse).code).toBe(
      API_ERROR_CODES.loanPaymentOverpayConfirmationRequired,
    );
    expect(await getMortgage()).toMatchObject({ categoryId: mortgage.transaction.categoryId, tags: [] });

    // The link is made before the category is checked, so this failure has to take it back.
    const badCategory = { ...answers, categoryId: generateRandomRecordId() };
    expect((await save({ items: mortgage.items, answers: badCategory, confirmOverpay: true })).statusCode).toBe(
      ERROR_CODES.NotFoundError,
    );
    expect((await getMortgage())!.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.not_transfer);

    // A loan payment needs no category or tag, but the answers saved with the confirmation still apply.
    expect((await save({ items: mortgage.items, answers, confirmOverpay: true })).statusCode).toBe(200);
    expect((await save({ items: mortgage.items, answers })).statusCode).toBe(ERROR_CODES.NotFoundError);
    expect(await getMortgage()).toMatchObject({
      categoryId: housing.id,
      tags: [{ id: tag.id }],
      transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
    });
    expect((await queue()).map(([name]) => name)).not.toContain('Chase Mortgage');

    const [stale, declined, approved] = [
      suggestionOf({ amount: 75 }),
      suggestionOf({ amount: 65 }),
      suggestionOf({ amount: 55 }),
    ];
    // Linked by hand after the page loaded, so the open suggestion must not touch that link.
    await helpers.updateTransaction({
      id: stale.transaction.id as RecordId,
      payload: { linkedAssetId: car.accountId },
      raw: true,
    });
    expect((await save({ items: stale.items, answers: { payment: 'confirm' } })).statusCode).toBe(
      ERROR_CODES.NotFoundError,
    );
    expect((await save({ items: declined.items, answers: { payment: 'reject' } })).statusCode).toBe(200);
    // The hand-made link is the payee's latest answer, although its unused suggestion is still stored.
    // The mortgage is paid off by now, so its lender's next payment gets no suggestion.
    await sync([
      ...transactions,
      feedRow({ merchant: 'Shell', amount: -85 }),
      feedRow({ merchant: 'Chase Mortgage', amount: -900 }),
    ]);
    expect((await save({ items: approved.items, answers: { payment: 'confirm' } })).statusCode).toBe(200);

    const linkOf = async ({ transaction }: typeof approved) =>
      (await helpers.getTransactionById({ id: transaction.id, raw: true }))!.linkedAssetId;
    expect(await linkOf(approved)).toBe(car.accountId);
    expect(await linkOf(declined)).toBeNull();
    const openSuggestions = async () =>
      (await suggestions())
        .map(({ transaction, item }) => [transaction.amount, item.suggestedAccountId])
        .toSorted((a, b) => Number(a[0]) - Number(b[0]));
    expect(await openSuggestions()).toEqual([
      [85, car.accountId],
      [250, volta.id],
    ]);
    // Declining the link leaves the row's other prompt alone.
    const declinedEntry = (await helpers.getReviewEntries({ raw: true })).find(
      (entry) => entry.kind === 'transaction' && entry.transaction.id === declined.transaction.id,
    );
    expect(declinedEntry?.items.map((item) => item.type).toSorted()).toEqual([
      missingTags,
      syncedTransaction,
      uncategorized,
    ]);

    await helpers.updateAccount({ id: volta.id, payload: { status: ACCOUNT_STATUSES.archived }, raw: true });
    expect(await openSuggestions()).toEqual([[85, car.accountId]]);

    // A confirmed loan payment leaves nothing to look at, even when every new row is asked about.
    await helpers.updateAccount({ id: volta.id, payload: { status: ACCOUNT_STATUSES.active }, raw: true });
    const toVolta = suggestionOf({ amount: 250 });
    expect((await save({ items: toVolta.items, answers: { payment: 'confirm' } })).statusCode).toBe(200);
    expect((await queue()).map(([name]) => name)).not.toContain('Acme Finance');
  }, 30_000);

  it('asks to confirm transfers a sync linked, and queues imported files', async () => {
    await helpers.patchUserSettings({
      patch: { matchTransfersWithManualAccounts: true, review: { checkBankSync: true, checkImports: true } },
      raw: true,
    });
    const cash = await helpers.createAccount({
      payload: { ...helpers.buildAccountPayload(), currencyCode: 'USD' },
      raw: true,
    });
    const { income, expense } = TRANSACTION_TYPES;
    const defaultCategoryId = await helpers.getUserDefaultCategoryId();
    for (const { amount, transactionType, daysAgo } of [
      { amount: 200, transactionType: income, daysAgo: 0 },
      { amount: 300, transactionType: income, daysAgo: 0 },
      { amount: 400, transactionType: income, daysAgo: 31 },
      { amount: 500, transactionType: expense, daysAgo: 0 },
      { amount: 600, transactionType: income, daysAgo: 31 },
    ]) {
      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: cash.id,
          categoryId: defaultCategoryId,
          amount,
          transactionType,
          note: `Cash ${amount}`,
          time: subDays(new Date(), daysAgo).toISOString(),
        }),
        raw: true,
      });
    }
    const transactions = [
      feedRow({ merchant: 'Wrong pair', amount: -200 }),
      feedRow({ merchant: 'To cash', amount: -300 }),
      // The other side of these two is over 30 days old; one recent side is enough to ask.
      feedRow({ merchant: 'Late match', amount: -400, daysAgo: 29 }),
      feedRow({ merchant: 'Old pair', amount: -600, daysAgo: 29 }),
      feedRow({ merchant: 'Wrong income', amount: 500 }),
    ];
    const { sync } = await connectAndSync({ transactions });

    // One entry per transfer, on its outgoing side, which the user's own row can be.
    const asked = [syncedTransaction, transferMatch, uncategorized];
    expect((await queue()).toSorted()).toEqual([
      ['Cash 500', [transferMatch]],
      ['Late match', asked],
      ['Old pair', asked],
      ['To cash', asked],
      ['Wrong pair', asked],
    ]);
    await helpers.patchUserSettings({ patch: { review: { transfers: false } }, raw: true });
    expect(await queue()).toEqual([]);
    await helpers.patchUserSettings({ patch: { review: { transfers: true } }, raw: true });

    const natureOf = async ({ id }: { id: string }) =>
      (await helpers.getTransactionById({ id, raw: true }))!.transferNature;

    const right = await entryOf({ note: 'To cash' });
    const groceries = await helpers.addCustomCategory({ name: 'Savings', color: '#112233', raw: true });
    await helpers.updateTransaction({
      id: right.transaction.id as RecordId,
      payload: { categoryId: groceries.id },
      raw: true,
    });
    expect((await entryOf({ note: 'To cash' })).items.map((item) => item.type).toSorted()).toEqual([
      syncedTransaction,
      transferMatch,
    ]);
    expect((await save({ items: right.items, answers: { transfer: 'confirm' } })).statusCode).toBe(200);
    expect((await queue()).map(([name]) => name)).not.toContain('To cash');
    expect(await natureOf(right.transaction)).toBe(TRANSACTION_TRANSFER_NATURE.common_transfer);

    // The category goes to the outgoing side only, because the pair is split before it is set.
    const wrong = await entryOf({ note: 'Wrong pair' });
    const split = () => save({ items: wrong.items, answers: { transfer: 'reject', categoryId: groceries.id } });
    expect((await split()).statusCode).toBe(200);
    expect((await split()).statusCode).toBe(ERROR_CODES.NotFoundError);
    expect(await helpers.getTransactionById({ id: wrong.transaction.id, raw: true })).toMatchObject({
      categoryId: groceries.id,
      transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    });

    for (const note of ['Cash 500', 'Old pair']) {
      const { items } = await entryOf({ note });
      expect((await save({ items, answers: { transfer: 'reject' } })).statusCode).toBe(200);
    }
    // Both sides are asked about however old they are, and the user's own rows don't count as synced.
    const queued = await queue();
    expect(queued.toSorted()).toEqual([
      ['Cash 200', [uncategorized]],
      ['Cash 500', [uncategorized]],
      ['Cash 600', [uncategorized]],
      ['Late match', asked],
      ['Old pair', [syncedTransaction, uncategorized]],
      ['Wrong income', [uncategorized]],
    ]);

    const late = await entryOf({ note: 'Late match' });
    const keep = { transfer: 'confirm', categoryId: groceries.id } as const;
    expect((await save({ items: late.items, answers: keep })).statusCode).toBe(200);
    expect(await helpers.getTransactionById({ id: late.transaction.id, raw: true })).toMatchObject({
      categoryId: groceries.id,
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
    });

    const trashed = await entryOf({ note: 'Cash 200' });
    expect((await helpers.deleteTransaction({ id: trashed.transaction.id })).statusCode).toBe(200);
    expect(await queue()).toEqual(queued.filter(([name]) => name !== 'Cash 200' && name !== 'Late match'));
    expect((await helpers.getReviewSummary({ raw: true })).total).toBe(4);

    // A sync cleans up closed questions, but the ones of a trashed row come back with it.
    transactions.push(feedRow({ merchant: 'After trash', amount: -1 }));
    await sync(transactions);
    expect((await helpers.restoreTrash({ transactionIds: [trashed.transaction.id as RecordId] })).statusCode).toBe(200);
    expect(await queue()).toContainEqual(['Cash 200', [uncategorized]]);

    // A failure to queue questions never costs the synced rows.
    jest.spyOn(ReviewItems, 'bulkCreate').mockRejectedValueOnce(new Error('Queue is down'));
    transactions.push(feedRow({ merchant: 'Not queued', amount: -2 }));
    await sync(transactions);
    expect((await helpers.getTransactions({ raw: true })).map((tx) => tx.note)).toContain('Not queued');
    expect((await queue()).map(([name]) => name)).not.toContain('Not queued');
    await helpers.dismissReviewItems({ payload: { all: true }, raw: true });

    // The helper's own rows are from 2024, too old to ask about.
    const { imported } = await helpers.runCsvImport({
      accountId: cash.id,
      currencyCode: 'USD',
      extraRows: [`${format(new Date(), 'yyyy-MM-dd')},12.00,Imported today,,A,USD,expense`],
    });
    expect(imported).toBe(3);
    expect(await queue()).toEqual([['Imported today', [syncedTransaction, uncategorized]]]);

    // With its source switched off, a row stays only for what it is missing.
    await helpers.patchUserSettings({ patch: { review: { checkImports: false } }, raw: true });
    expect(await queue()).toEqual([['Imported today', [uncategorized]]]);

    // What an MCP client adds waits to be seen by default, even with nothing missing.
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read', 'finance:write'] });
    const createOverMcp = async (args: Record<string, unknown>) => {
      const res = await mcpHelpers.callMcpTool({ token, name: 'create_transaction', args });
      const { result } = mcpHelpers.readMcpMessage({ res });
      expect(result).not.toHaveProperty('isError', true);
      const [content] = result!.content as { text: string }[];
      return JSON.parse(content!.text) as TransactionApiResponse[];
    };
    await createOverMcp({
      accountId: cash.id,
      amount: 7,
      transactionType: expense,
      transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      categoryId: groceries.id,
      note: 'From AI',
    });
    expect((await queue()).toSorted()).toEqual([
      ['From AI', [syncedTransaction]],
      ['Imported today', [uncategorized]],
    ]);
    const fromAi = await entryOf({ note: 'From AI' });
    const importedToday = await entryOf({ note: 'Imported today' });
    expect((await helpers.getReviewSubjectIds({ raw: true })).toSorted()).toEqual(
      [fromAi.transaction.id, importedToday.transaction.id].toSorted(),
    );

    await helpers.patchUserSettings({ patch: { review: { checkMcp: false } }, raw: true });
    expect(await helpers.getReviewSubjectIds({ raw: true })).toEqual([importedToday.transaction.id]);
    await helpers.patchUserSettings({ patch: { review: { checkMcp: true } }, raw: true });

    // Marking a transaction reviewed clears everything about it, and nothing else.
    await helpers.dismissReviewItems({ payload: { subjectIds: [fromAi.transaction.id as RecordId] }, raw: true });
    expect(await queue()).toEqual([['Imported today', [uncategorized]]]);
    expect((await helpers.dismissReviewItems({ payload: { subjectIds: [] } })).statusCode).toBe(
      ERROR_CODES.ValidationError,
    );

    // A transfer from an MCP client is one entry, on its outgoing side.
    const wallet = await helpers.createAccount({
      payload: { ...helpers.buildAccountPayload(), currencyCode: 'USD' },
      raw: true,
    });
    const [outgoing, incoming] = await createOverMcp({
      accountId: cash.id,
      amount: 70,
      transactionType: expense,
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAccountId: wallet.id,
      destinationAmount: 70,
      note: 'AI transfer',
    });
    expect((await queue()).toSorted()).toEqual([
      ['AI transfer', [syncedTransaction, uncategorized]],
      ['Imported today', [uncategorized]],
    ]);
    const waiting = await helpers.getReviewSubjectIds({ raw: true });
    expect(waiting).toContain(outgoing!.id);
    expect(waiting).not.toContain(incoming!.id);
    const bothSides = [outgoing!.id, incoming!.id] as RecordId[];
    await helpers.dismissReviewItems({ payload: { subjectIds: bothSides }, raw: true });
    expect(await queue()).toEqual([['Imported today', [uncategorized]]]);

    const itemTypesOf = async ({ id }: { id: string }) =>
      (await helpers.getReviewEntries({ raw: true }))
        .find((entry) => entry.kind === 'transaction' && entry.transaction.id === id)
        ?.items.map((item) => item.type)
        .toSorted() ?? [];

    const handTyped = (await helpers.getTransactions({ accountIds: [cash.id], raw: true })).find(
      (tx) => tx.note === 'Cash 500',
    )!;
    await createOverMcp({
      accountId: wallet.id,
      amount: 500,
      transactionType: income,
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationTransactionId: handTyped.id,
    });
    expect(await natureOf(handTyped)).toBe(TRANSACTION_TRANSFER_NATURE.common_transfer);
    const linkedRowItems = await itemTypesOf(handTyped);

    await helpers.patchUserSettings({ patch: { review: { checkBankSync: false, checkMcp: true } }, raw: true });
    const [aiBankRow] = await createOverMcp({
      accountId: right.transaction.accountId,
      amount: 7.77,
      transactionType: expense,
      transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      categoryId: groceries.id,
      note: 'AI bank row',
    });
    expect(await itemTypesOf(aiBankRow!)).toEqual([syncedTransaction]);
    transactions.push(feedRow({ merchant: 'AI bank row', amount: -7.77 }));
    await sync(transactions);
    expect((await helpers.getTransactions({ raw: true })).filter((tx) => +tx.amount === 7.77)).toEqual([
      expect.objectContaining({ id: aiBankRow!.id, accountType: ACCOUNT_TYPES.lunchflow }),
    ]);

    // Linking to the user's own row doesn't make it news, and a bank confirming an MCP row doesn't review it.
    expect({
      linkedRowIsNews: linkedRowItems.includes(syncedTransaction),
      confirmedRowItems: await itemTypesOf(aiBankRow!),
    }).toEqual({ linkedRowIsNews: false, confirmedRowItems: [syncedTransaction] });

    // An imported row follows the file import switch even after the bank confirms it.
    const bankAccountId = right.transaction.accountId;
    const waitingItems = [syncedTransaction, uncategorized];
    await helpers.patchUserSettings({
      patch: { review: { checkImports: true, checkBankSync: false, checkMcp: false } },
      raw: true,
    });
    await helpers.runCsvImport({
      accountId: bankAccountId,
      currencyCode: 'USD',
      extraRows: [`${new Date().toISOString().slice(0, 10)},8.88,Imported bank row,,A,USD,expense`],
    });
    const { transaction: importedBankRow } = await entryOf({ note: 'Imported bank row' });
    expect(await itemTypesOf(importedBankRow)).toEqual(waitingItems);
    transactions.push(feedRow({ merchant: 'Imported bank row', amount: -8.88 }));
    await sync(transactions);
    expect((await helpers.getTransactions({ raw: true })).filter((tx) => +tx.amount === 8.88)).toEqual([
      expect.objectContaining({ id: importedBankRow.id, accountType: ACCOUNT_TYPES.lunchflow }),
    ]);
    expect(await itemTypesOf(importedBankRow)).toEqual(waitingItems);

    // A synced row follows the bank sync switch even after its account is unlinked.
    await helpers.patchUserSettings({
      patch: { review: { checkBankSync: true, checkImports: false, checkMcp: false } },
      raw: true,
    });
    transactions.push(feedRow({ merchant: 'Before unlink', amount: -9.99 }));
    await sync(transactions);
    const { transaction: syncedRow } = await entryOf({ note: 'Before unlink' });
    expect(await itemTypesOf(syncedRow)).toEqual(waitingItems);
    expect((await helpers.unlinkAccountFromBankConnection({ id: bankAccountId, raw: false })).statusCode).toBe(200);
    expect(await itemTypesOf(syncedRow)).toEqual(waitingItems);
    await helpers.patchUserSettings({ patch: { review: { checkBankSync: false } }, raw: true });
    expect(await itemTypesOf(syncedRow)).toEqual([uncategorized]);
  }, 45_000);
});
