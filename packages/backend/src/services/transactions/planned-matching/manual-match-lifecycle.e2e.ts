import {
  ACCOUNT_TYPES,
  BANK_PROVIDER_TYPE,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  asDecimal,
} from '@bt/shared/types';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import type { TransactionApiResponse } from '@root/serializers/transactions.serializer';
import * as helpers from '@tests/helpers';
import { useSelfHost } from '@tests/helpers/self-host';
import { AKAHU_ACCOUNT_1_ID } from '@tests/mocks/akahu/data';
import { getAkahuTransactionsMock } from '@tests/mocks/akahu/mock-api';
import { type FixedTransaction, MOCK_IDENTIFICATION_HASH_1 } from '@tests/mocks/enablebanking/data';
import { checking, posted } from '@tests/mocks/plaid/data';
import { mockProvider as createPlaidMock, page } from '@tests/mocks/plaid/mock-api';
import { addHours, addMinutes, format, startOfDay, subDays } from 'date-fns';

const TODAY = startOfDay(new Date());
const noon = ({ daysAgo }: { daysAgo: number }) => addHours(subDays(TODAY, daysAgo), 12);
const dayKey = ({ daysAgo }: { daysAgo: number }) => format(subDays(TODAY, daysAgo), 'yyyy-MM-dd');

const listRows = async ({ accountId }: { accountId: string }) =>
  (await helpers.getTransactions({
    accountIds: [accountId as RecordId],
    raw: true,
  })) as unknown as TransactionApiResponse[];

const readRow = async ({ id }: { id: string }) =>
  (await helpers.getTransactionById({ id, raw: true })) as unknown as TransactionApiResponse;

const createManualRow = async ({
  accountId,
  amount,
  time,
  note,
  extra = {},
}: {
  accountId: string;
  amount: number;
  time: Date;
  note: string;
  extra?: Record<string, unknown>;
}) => {
  const [tx] = await helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({ accountId: accountId as RecordId, amount, time: time.toISOString(), note }),
      ...extra,
    },
    raw: true,
  });
  return tx!;
};

const akahuFeed = ({ items }: { items: { _id: string; amount: number; date: Date; description: string }[] }) => ({
  success: true,
  cursor: { next: null },
  items: items.map((tx) => ({
    ...tx,
    _account: AKAHU_ACCOUNT_1_ID,
    amount: asDecimal(tx.amount),
    date: tx.date.toISOString(),
    type: 'EFTPOS',
  })),
});
type AkahuItem = Parameters<typeof akahuFeed>[0]['items'][number];

const connectAkahu = async ({ items }: { items: AkahuItem[] }) => {
  const { connectionId } = await helpers.akahu.pairAkahuUser();
  const { account } = await helpers.akahu.connectAccountsAndSync({
    connectionId,
    accountId: AKAHU_ACCOUNT_1_ID,
    mockedTransactions: akahuFeed({ items }),
  });
  const sync = async ({ items: next }: { items: AkahuItem[] }) => {
    global.mswMockServer.use(
      getAkahuTransactionsMock({ response: akahuFeed({ items: next }), accountId: AKAHU_ACCOUNT_1_ID }),
    );
    await helpers.bankDataProviders.syncTransactionsForAccount({ connectionId, accountId: account.id, raw: true });
  };
  return { accountId: account.id as string, connectionId, sync };
};

const ANCHOR: AkahuItem = { _id: 'anchor', amount: -12.34, date: noon({ daysAgo: 20 }), description: 'ANCHOR' };

describe('Matched rows over their lifetime', () => {
  describe('Enable Banking', () => {
    useSelfHost();
    beforeEach(() => helpers.enablebanking.resetSessionCounter());
    afterEach(() => helpers.enablebanking.resetTransactionConfig());

    it('a cancelled pending payment hands the row back, a booked copy upgrades a matched transfer leg', async () => {
      await helpers.patchUserSettings({ patch: { importPendingBankTransactions: true }, raw: true });
      const card = { currency: 'EUR', isExpense: true, counterpartyIban: null } as const;
      helpers.enablebanking.setFixedTransactions([
        {
          ...card,
          status: 'BOOK',
          amount: '99.00',
          bookingDate: dayKey({ daysAgo: 20 }),
          entryReference: 'anchor_ref',
          remittanceInformation: ['ANCHOR'],
        },
      ]);
      const { connectionId } = await helpers.bankDataProviders.connectProvider({
        providerType: BANK_PROVIDER_TYPE.ENABLE_BANKING,
        credentials: helpers.enablebanking.mockCredentials(),
        raw: true,
      });
      const state = await helpers.enablebanking.getConnectionState(connectionId);
      await helpers.makeRequest({
        method: 'post',
        url: '/bank-data-providers/enablebanking/oauth-callback',
        payload: { connectionId, code: helpers.enablebanking.mockAuthCode, state },
      });
      const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
        connectionId,
        accountExternalIds: [MOCK_IDENTIFICATION_HASH_1],
        raw: true,
      });
      const accountId = syncedAccounts[0]!.id as string;
      const sync = () => helpers.bankDataProviders.syncTransactionsForAccount({ connectionId, accountId, raw: true });

      const cash = await helpers.createAccount({ raw: true });
      const plain = await createManualRow({ accountId, amount: 50, time: noon({ daysAgo: 3 }), note: 'Gym' });
      const leg = await createManualRow({
        accountId,
        amount: 70,
        time: noon({ daysAgo: 3 }),
        note: 'To savings',
        extra: {
          destinationAccountId: cash.id,
          destinationAmount: 70,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        },
      });

      const pending = (amount: string): FixedTransaction => ({
        ...card,
        status: 'PDNG',
        amount,
        transactionDate: dayKey({ daysAgo: 2 }),
        remittanceInformation: [`CARD HOLD ${amount}`],
      });
      helpers.enablebanking.setFixedTransactions([pending('50.00'), pending('70.00')]);
      await sync();
      expect((await readRow({ id: plain.id })).manualMatch).not.toBeNull();
      expect((await readRow({ id: leg.id })).manualMatch).not.toBeNull();

      helpers.enablebanking.setFixedTransactions([
        { ...pending('50.00'), status: 'CNCL' },
        {
          ...card,
          status: 'BOOK',
          amount: '70.00',
          bookingDate: dayKey({ daysAgo: 1 }),
          entryReference: 'booked_70',
          remittanceInformation: ['CARD 70'],
        },
      ]);
      await sync();

      expect(await readRow({ id: plain.id })).toMatchObject({
        accountType: ACCOUNT_TYPES.system,
        originalId: null,
        note: 'Gym',
        manualMatch: null,
      });
      const upgraded = await readRow({ id: leg.id });
      expect(upgraded).toMatchObject({
        accountType: ACCOUNT_TYPES.enableBanking,
        transferId: leg.transferId,
        isPending: false,
        manualMatch: { matchedAt: expect.any(String) },
      });
      expect(await listRows({ accountId })).toHaveLength(3);

      // A booked row with the marker is not a duplicate: reconcile-duplicates leaves it alone.
      await helpers.bankDataProviders.reconcileDuplicates({ connectionId, accountId, raw: true });
      expect(await listRows({ accountId })).toHaveLength(3);
    }, 30000);
  });

  describe('Plaid', () => {
    helpers.plaid.usePlaidEnv();

    it('a removed row hands the row back, and a re-issued copy merges again', async () => {
      const { state, handlers } = createPlaidMock();
      global.mswMockServer.use(...handlers);
      state.sync = () => page({ cursor: 'initial', added: [posted({ id: 'anchor', amount: 99 })] });
      const { connectionId } = await helpers.plaid.pairPlaidUser();
      const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
        connectionId,
        accountExternalIds: [checking().account_id],
        raw: true,
      });
      const accountId = syncedAccounts[0]!.id as string;
      const sync = () => helpers.bankDataProviders.syncTransactionsForAccount({ connectionId, accountId, raw: true });

      const manual = await createManualRow({ accountId, amount: 12, time: noon({ daysAgo: 4 }), note: 'Lunch' });

      state.sync = () => page({ cursor: 'first', added: [posted({ id: 'p-1' })] });
      await sync();
      expect(await readRow({ id: manual.id })).toMatchObject({ originalId: 'p-1', accountType: ACCOUNT_TYPES.plaid });

      // Plaid re-issues a row as removed + added: the removal hands the row back, the new copy merges again.
      state.sync = () =>
        page({ cursor: 'reissued', removed: [{ transaction_id: 'p-1' }], added: [posted({ id: 'p-2' })] });
      await sync();
      expect(await readRow({ id: manual.id })).toMatchObject({ originalId: 'p-2', accountType: ACCOUNT_TYPES.plaid });
      expect(await listRows({ accountId })).toHaveLength(2);

      state.sync = () => page({ cursor: 'gone', removed: [{ transaction_id: 'p-2' }] });
      await sync();
      expect(await readRow({ id: manual.id })).toMatchObject({
        originalId: null,
        accountType: ACCOUNT_TYPES.system,
        note: 'Lunch',
        manualMatch: null,
      });
      expect(await listRows({ accountId })).toHaveLength(2);
    }, 30000);
  });

  describe('Reconciliation', () => {
    it('merges, removes and restores manual rows on a bank account without moving its balance', async () => {
      const { accountId, sync } = await connectAkahu({ items: [ANCHOR] });
      const manualAccount = await helpers.createAccount({ raw: true });
      const elsewhere = await createManualRow({
        accountId: manualAccount.id,
        amount: 5,
        time: noon({ daysAgo: 1 }),
        note: 'Cash',
      });
      const typed = await createManualRow({ accountId, amount: 34, time: noon({ daysAgo: 1 }), note: 'Typed' });
      const twinA = await createManualRow({ accountId, amount: 10, time: noon({ daysAgo: 2 }), note: 'Twin' });
      const twinB = await createManualRow({ accountId, amount: 10, time: noon({ daysAgo: 2 }), note: 'Twin' });
      await sync({ items: [ANCHOR, { _id: 'bank_33', amount: -33, date: noon({ daysAgo: 1 }), description: 'SHOP' }] });
      const bankRowId = (await listRows({ accountId })).find((row) => row.originalId === 'bank_33')!.id as RecordId;
      const { currentBalance } = await helpers.readAccount({ accountId });

      const refused = [
        {
          name: 'manual survivor over a bank row',
          request: helpers.reconciliationMerge({ transactionIds: [typed.id, bankRowId], survivorId: typed.id }),
        },
        { name: 'row on a manual account', request: helpers.reconciliationRemove({ transactionIds: [elsewhere.id] }) },
      ];
      for (const c of refused) {
        expect({ case: c.name, status: (await c.request).statusCode }).toEqual({ case: c.name, status: 422 });
      }

      await helpers.reconciliationMerge({ transactionIds: [typed.id, bankRowId], survivorId: bankRowId, raw: true });
      await helpers.reconciliationMerge({ transactionIds: [twinA.id, twinB.id], survivorId: twinA.id, raw: true });
      expect((await listRows({ accountId })).map((row) => row.id).toSorted()).toEqual(
        [
          bankRowId,
          twinA.id,
          (await listRows({ accountId })).find((row) => row.originalId === 'anchor')!.id,
        ].toSorted(),
      );
      expect((await helpers.readAccount({ accountId })).currentBalance).toBe(currentBalance);

      await helpers.reconciliationRestore({ transactionIds: [typed.id, twinB.id], raw: true });
      expect(await listRows({ accountId })).toHaveLength(5);
      expect((await helpers.readAccount({ accountId })).currentBalance).toBe(currentBalance);
    }, 30000);

    it('rebuilds the opening balance and the days before the seam when it removes, merges or restores a row typed before it', async () => {
      const summarize = async ({ accountId }: { accountId: string }) => {
        const { account, history } = await helpers.snapshotSeamAccount({ accountId });
        return {
          initialBalance: account.initialBalance,
          refInitialBalance: account.refInitialBalance,
          currentBalance: account.currentBalance,
          refCurrentBalance: account.refCurrentBalance,
          history: history
            .map((row) => ({ date: helpers.dateKey({ date: row.date }), amount: row.amount }))
            .toSorted((a, b) => a.date.localeCompare(b.date)),
        };
      };

      for (const currencyCode of [global.BASE_CURRENCY_CODE, 'USD']) {
        const { id: accountId } = await helpers.createSeamAccount({ currencyCode });
        const solo = await createManualRow({ accountId, amount: 7, time: noon({ daysAgo: 3 }), note: 'Solo' });
        const twinA = await createManualRow({ accountId, amount: 10, time: noon({ daysAgo: 2 }), note: 'Twin' });
        const twinB = await createManualRow({ accountId, amount: 10, time: noon({ daysAgo: 2 }), note: 'Twin' });
        const typed = await summarize({ accountId });

        // S stays the bank's, so a hidden expense lowers the opening balance; a delete through the
        // hooks is the reference for every day before the seam.
        const expectOpeningMoved = async ({ from, by }: { from: typeof typed; by: number }) => {
          const state = await summarize({ accountId });
          expect({ currencyCode, initialBalance: state.initialBalance, currentBalance: state.currentBalance }).toEqual({
            currencyCode,
            initialBalance: from.initialBalance + by,
            currentBalance: from.currentBalance,
          });
          return state;
        };
        const expectState = async ({ state }: { state: typeof typed }) =>
          expect({ currencyCode, state: await summarize({ accountId }) }).toEqual({ currencyCode, state });

        await helpers.reconciliationRemove({ transactionIds: [solo.id], raw: true });
        const withoutSolo = await expectOpeningMoved({ from: typed, by: -7 });
        await helpers.reconciliationRestore({ transactionIds: [solo.id], raw: true });
        await expectState({ state: typed });
        expect((await helpers.deleteTransaction({ id: solo.id })).statusCode).toBe(200);
        await expectState({ state: withoutSolo });

        await helpers.reconciliationMerge({ transactionIds: [twinA.id, twinB.id], survivorId: twinA.id, raw: true });
        const merged = await expectOpeningMoved({ from: withoutSolo, by: -10 });
        await helpers.reconciliationRestore({ transactionIds: [twinB.id], raw: true });
        await expectState({ state: withoutSolo });
        expect((await helpers.deleteTransaction({ id: twinB.id })).statusCode).toBe(200);
        await expectState({ state: merged });
        // Frees the bank account for the next currency's link.
        await helpers.deleteAccount({ id: accountId, raw: true });
      }
    }, 60000);
  });

  describe('locks and unlink', () => {
    it('flags a balance adjustment from the seam on, and a matched row reads as unmatched after an unlink', async () => {
      const linked = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ currencyCode: 'USD', initialBalance: 1000 }),
        raw: true,
      });
      await helpers.linkToLunchFlow({
        accountId: linked.id,
        balance: 1200,
        residualTarget: 'adjustment',
        bankTransactions: {
          transactions: [
            {
              id: 'lf-bank-7',
              accountId: 1001,
              amount: asDecimal(-7),
              currency: 'USD',
              date: addMinutes(new Date(), 1).toISOString(),
              merchant: 'Shop',
              description: 'Shop',
              isPending: false,
            },
          ],
          total: 1,
        },
      });
      await helpers.bankDataProviders.waitForAccountsSyncToSettle();
      const typed = await createManualRow({
        accountId: linked.id,
        amount: 5,
        time: noon({ daysAgo: 0 }),
        note: 'Mine',
      });

      const rows = await listRows({ accountId: linked.id });
      const adjustment = rows.find((row) => row.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet)!;
      expect({
        adjustment: adjustment.isLockedBalanceAdjustment,
        typed: rows.find((row) => row.id === typed.id)!.isLockedBalanceAdjustment,
        bank: rows.find((row) => row.originalId === 'lf-bank-7')!.isLockedBalanceAdjustment,
        detail: (await readRow({ id: adjustment.id })).isLockedBalanceAdjustment,
      }).toEqual({ adjustment: true, typed: false, bank: false, detail: true });
      expect((await helpers.deleteTransaction({ id: adjustment.id })).statusCode).toBe(422);

      const { accountId, connectionId, sync } = await connectAkahu({ items: [ANCHOR] });
      const matched = await createManualRow({ accountId, amount: 25, time: noon({ daysAgo: 2 }), note: 'Taxi' });
      const messageRow = await createManualRow({
        accountId,
        amount: 15,
        time: noon({ daysAgo: 2 }),
        note: 'Phone',
        extra: { importSource: 'message-import' },
      });
      const bankItems = [ANCHOR, { _id: 'bank_25', amount: -25, date: noon({ daysAgo: 1 }), description: 'TAXI' }];
      await sync({
        items: [...bankItems, { _id: 'bank_15', amount: -15, date: noon({ daysAgo: 1 }), description: 'APP' }],
      });
      expect((await readRow({ id: matched.id })).manualMatch).not.toBeNull();
      expect((await readRow({ id: messageRow.id })).manualMatch).not.toBeNull();

      await helpers.unlinkAccountFromBankConnection({ id: accountId, raw: true });
      expect(await readRow({ id: matched.id })).toMatchObject({ accountType: ACCOUNT_TYPES.system, manualMatch: null });
      expect(await readRow({ id: messageRow.id })).toMatchObject({
        accountType: ACCOUNT_TYPES.system,
        manualMatch: null,
      });
      expect((await helpers.unmatchTransaction({ id: matched.id })).statusCode).toBe(422);

      // Edited while manual, then relinked: the row is the bank's again, with no merge left to undo.
      await helpers.updateTransaction({ id: matched.id, payload: { amount: 27 } });
      await helpers.akahu.connectAccountsAndSync({
        connectionId,
        accountId: AKAHU_ACCOUNT_1_ID,
        mockedTransactions: akahuFeed({ items: bankItems }),
      });
      await helpers.bankDataProviders.waitForAccountsSyncToSettle();
      expect(await readRow({ id: matched.id })).toMatchObject({
        accountType: ACCOUNT_TYPES.akahu,
        amount: 27,
        manualMatch: null,
      });
      expect((await helpers.unmatchTransaction({ id: matched.id })).statusCode).toBe(422);
      const rowCount = (await listRows({ accountId })).length;
      await sync({ items: bankItems });
      expect(await listRows({ accountId })).toHaveLength(rowCount);
      expect(await readRow({ id: matched.id })).toMatchObject({ amount: 27 });
    }, 30000);
  });
});
