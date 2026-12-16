import {
  ACCOUNT_TYPES,
  BANK_PROVIDER_TYPE,
  RESOURCE_TYPES,
  type RecordId,
  SHARE_PERMISSIONS,
  SUBSCRIPTION_FREQUENCIES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  asDecimal,
} from '@bt/shared/types';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { TransactionApiResponse } from '@root/serializers/transactions.serializer';
import * as helpers from '@tests/helpers';
import { useSelfHost } from '@tests/helpers/self-host';
import { AKAHU_ACCOUNT_1_ID } from '@tests/mocks/akahu/data';
import { getAkahuTransactionsMock } from '@tests/mocks/akahu/mock-api';
import { type FixedTransaction, MOCK_IDENTIFICATION_HASH_1 } from '@tests/mocks/enablebanking/data';
import { getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import { addHours, addMinutes, format, startOfDay, subDays, subMinutes } from 'date-fns';

import { DOMAIN_EVENTS, eventBus } from '../../common/event-bus';

const TODAY = startOfDay(new Date());
const noon = ({ daysAgo }: { daysAgo: number }) => addHours(subDays(TODAY, daysAgo), 12);
const dayKey = ({ daysAgo }: { daysAgo: number }) => format(subDays(TODAY, daysAgo), 'yyyy-MM-dd');

const listRows = async ({ accountId }: { accountId: string }) =>
  (await helpers.getTransactions({
    accountIds: [accountId as RecordId],
    raw: true,
  })) as unknown as TransactionApiResponse[];

const snapshot = async ({ accountId }: { accountId: string }) => {
  const [account, rows] = await Promise.all([
    helpers.readAccount({ accountId }),
    helpers.getBalanceHistory({ accountId, raw: true }),
  ]);
  return {
    currentBalance: account.currentBalance,
    initialBalance: account.initialBalance,
    balances: rows
      .map((row) => ({ date: helpers.dateKey({ date: row.date }), amount: Number(row.amount) }))
      .toSorted((a, b) => a.date.localeCompare(b.date)),
  };
};

interface ManualRow {
  amount: number;
  time: Date;
  note: string;
  transactionType?: TRANSACTION_TYPES;
  /** False for a row the bank rows of the scenario must leave alone. */
  merges?: boolean;
}

const createManualRows = async ({ accountId, rows }: { accountId: string; rows: ManualRow[] }) => {
  const ids: string[] = [];
  for (const { amount, time, note, transactionType = TRANSACTION_TYPES.expense } of rows) {
    const [tx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: accountId as RecordId,
        amount,
        time: time.toISOString(),
        note,
        transactionType,
      }),
      raw: true,
    });
    expect(tx!.accountType).toBe(ACCOUNT_TYPES.system);
    ids.push(tx!.id);
  }
  return ids;
};

/**
 * Runs `scenario` twice, without and with the manual rows, deleting the account in between.
 * After the merging sync every figure equals the plain sync with the rows that do not merge added
 * afterwards; after Unmatch it equals the plain sync with every manual row added afterwards.
 */
const expectMergeLikePlainSync = async ({
  scenario,
  manualRows,
}: {
  scenario: (params: { run: number }) => Promise<{ accountId: string; syncAgain: () => Promise<void> }>;
  manualRows: ManualRow[];
}) => {
  const kept = manualRows.filter((row) => row.merges === false);
  const merging = manualRows.filter((row) => row.merges !== false);

  const plain = await scenario({ run: 1 });
  await plain.syncAgain();
  const afterPlainSync = await snapshot({ accountId: plain.accountId });
  const plainRowCount = (await listRows({ accountId: plain.accountId })).length;
  await createManualRows({ accountId: plain.accountId, rows: kept });
  const plainPlusKept = await snapshot({ accountId: plain.accountId });
  await createManualRows({ accountId: plain.accountId, rows: merging });
  const plainPlusManual = await snapshot({ accountId: plain.accountId });
  await helpers.deleteAccount({ id: plain.accountId, raw: true });

  const run = await scenario({ run: 2 });
  const keptIds = await createManualRows({ accountId: run.accountId, rows: kept });
  const mergingIds = await createManualRows({ accountId: run.accountId, rows: merging });
  await run.syncAgain();

  const rows = await listRows({ accountId: run.accountId });
  const bankType = rows.find((row) => row.accountType !== ACCOUNT_TYPES.system)!.accountType;
  expect(rows).toHaveLength(plainRowCount + kept.length);
  const stateOf = (id: string) => {
    const row = rows.find((tx) => tx.id === id)!;
    return { id, accountType: row.accountType, matched: !!row.manualMatch };
  };
  expect([...mergingIds, ...keptIds].map(stateOf)).toEqual([
    ...mergingIds.map((id) => ({ id, accountType: bankType, matched: true })),
    ...keptIds.map((id) => ({ id, accountType: ACCOUNT_TYPES.system, matched: false })),
  ]);
  expect(await snapshot({ accountId: run.accountId })).toEqual(plainPlusKept);

  for (const id of mergingIds) await helpers.unmatchTransaction({ id, raw: true });
  expect(await listRows({ accountId: run.accountId })).toHaveLength(plainRowCount + manualRows.length);
  expect(await snapshot({ accountId: run.accountId })).toEqual(plainPlusManual);

  // The bank rows Unmatch created carry the bank ids, so the next sync neither duplicates nor re-merges.
  await run.syncAgain();
  expect(await listRows({ accountId: run.accountId })).toHaveLength(plainRowCount + manualRows.length);
  expect(await snapshot({ accountId: run.accountId })).toEqual(plainPlusManual);

  return { afterPlainSync, plainPlusManual };
};

const akahuFeed = ({
  items,
}: {
  items: { _id: string; amount: number; date: Date; description: string; merchant?: { _id: string; name: string } }[];
}) => ({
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
  return { connectionId, accountId: account.id as string, sync };
};

const connectEnableBanking = async () => {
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
  return { connectionId, accountId, sync };
};

const EB_CARD = { currency: 'EUR', isExpense: true, counterpartyIban: null } as const;
const ebBooked = ({
  ref,
  amount,
  daysAgo,
  balanceAfter,
  note,
}: {
  ref: string;
  amount: string;
  daysAgo: number;
  balanceAfter: string;
  note: string;
}): FixedTransaction => ({
  ...EB_CARD,
  status: 'BOOK',
  amount,
  bookingDate: dayKey({ daysAgo }),
  entryReference: ref,
  balanceAfter,
  remittanceInformation: [note],
});

describe('Merging a bank row into the row the user typed', () => {
  describe('balances: a merge does what creating the bank row does', () => {
    it('Monobank: a merging sync and Unmatch leave every figure where the plain sync puts it', async () => {
      const now = new Date();
      const initial = [
        helpers.monobank.buildTransaction({ amount: -10000, time: noon({ daysAgo: 10 }), balance: 900000 }),
        helpers.monobank.buildTransaction({ amount: 50000, time: noon({ daysAgo: 8 }), balance: 950000 }),
      ];
      const incoming = [
        ...initial,
        // Older than the seam (day 10), so a row typed before it is a candidate.
        helpers.monobank.buildTransaction({ amount: -3000, time: noon({ daysAgo: 12 }), balance: 910000 }),
        // From the seam on: leaves the row typed before the seam alone.
        helpers.monobank.buildTransaction({ amount: -4000, time: noon({ daysAgo: 7 }), balance: 946000 }),
        helpers.monobank.buildTransaction({ amount: -25000, time: addHours(subDays(TODAY, 2), 10), balance: 921000 }),
        // A later row closes day 2: re-creating the matched row must not write its own balance onto it.
        helpers.monobank.buildTransaction({ amount: -1000, time: addHours(subDays(TODAY, 2), 15), balance: 920000 }),
        helpers.monobank.buildTransaction({ amount: -1500, time: subMinutes(now, 1), balance: 918500 }),
      ];

      const scenario = async ({ run }: { run: number }) => {
        global.mswMockServer.use(getMonobankTransactionsMock({ response: initial }));
        const { connectionId } = await helpers.monobank.pair(`manual-match-mono-${run}`);
        const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
        const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
          connectionId,
          accountExternalIds: [accounts.find((account) => account.currency === 'UAH')!.externalId],
          raw: true,
        });
        const accountId = syncedAccounts[0]!.id as string;
        const syncAgain = async () => {
          global.mswMockServer.use(getMonobankTransactionsMock({ response: incoming }));
          const { jobGroupId } = await helpers.bankDataProviders.syncTransactionsForAccount({
            connectionId,
            accountId,
            raw: true,
          });
          const result = await helpers.bankDataProviders.waitForSyncJobsToComplete({
            connectionId,
            jobGroupId: jobGroupId!,
          });
          expect(result.status).toBe('completed');
        };
        return { accountId, syncAgain };
      };

      const { afterPlainSync } = await expectMergeLikePlainSync({
        scenario,
        manualRows: [
          { amount: 30, time: noon({ daysAgo: 13 }), note: 'Typed before the seam' },
          { amount: 40, time: noon({ daysAgo: 13 }), note: 'Typed before the seam', merges: false },
          { amount: 250, time: noon({ daysAgo: 4 }), note: 'Rent' },
          { amount: 15, time: TODAY, note: 'Coffee' },
        ],
      });
      // The bank's day closes stay the bank's: day 2 holds the later row's figure, not the matched one's.
      const closeOf = ({ daysAgo }: { daysAgo: number }) =>
        afterPlainSync.balances.find((row) => row.date === dayKey({ daysAgo }))!.amount;
      expect(closeOf({ daysAgo: 2 })).toBeLessThan(closeOf({ daysAgo: 7 }));
    }, 90000);

    describe('Enable Banking', () => {
      useSelfHost();
      beforeEach(() => helpers.enablebanking.resetSessionCounter());
      afterEach(() => helpers.enablebanking.resetTransactionConfig());

      it('a merging sync and Unmatch leave every figure where the plain sync puts it', async () => {
        const initial = [
          ebBooked({ ref: 'eb_a1', amount: '100.00', daysAgo: 10, balanceAfter: '900.00', note: 'ANCHOR ONE' }),
          ebBooked({ ref: 'eb_a2', amount: '20.00', daysAgo: 9, balanceAfter: '880.00', note: 'ANCHOR TWO' }),
        ];
        const incoming = [
          ...initial,
          ebBooked({ ref: 'eb_b0', amount: '40.00', daysAgo: 7, balanceAfter: '840.00', note: 'BOOKS' }),
          ebBooked({ ref: 'eb_b1', amount: '250.00', daysAgo: 2, balanceAfter: '590.00', note: 'RENT LANDLORD' }),
        ];

        const scenario = async () => {
          helpers.enablebanking.resetSessionCounter();
          helpers.enablebanking.setFixedTransactions(initial);
          const { accountId, sync } = await connectEnableBanking();
          return {
            accountId,
            syncAgain: async () => {
              helpers.enablebanking.setFixedTransactions(incoming);
              await sync();
            },
          };
        };

        await expectMergeLikePlainSync({
          scenario,
          manualRows: [
            { amount: 40, time: noon({ daysAgo: 12 }), note: 'Typed before the seam', merges: false },
            { amount: 250, time: noon({ daysAgo: 4 }), note: 'Rent' },
          ],
        });
      }, 60000);
    });

    it('Akahu: a merging sync and Unmatch leave every figure where the plain sync puts it', async () => {
      const initial: AkahuItem[] = [
        { _id: 'ak_a1', amount: -12.34, date: noon({ daysAgo: 6 }), description: 'ANCHOR' },
      ];
      const incoming: AkahuItem[] = [
        ...initial,
        { _id: 'ak_pre', amount: -33, date: noon({ daysAgo: 2 }), description: 'BEFORE THE SEAM' },
        { _id: 'ak_b0', amount: -40, date: subMinutes(new Date(), 2), description: 'BOOKS' },
        { _id: 'ak_b1', amount: -250, date: subMinutes(new Date(), 1), description: 'RENT LANDLORD' },
      ];

      const scenario = async () => {
        const { accountId, sync } = await connectAkahu({ items: initial });
        return { accountId, syncAgain: () => sync({ items: incoming }) };
      };

      await expectMergeLikePlainSync({
        scenario,
        manualRows: [
          // The connect day is the seam: a bank row from it on leaves a row typed before it alone.
          { amount: 33, time: noon({ daysAgo: 3 }), note: 'Typed before the seam' },
          { amount: 40, time: noon({ daysAgo: 3 }), note: 'Typed before the seam', merges: false },
          { amount: 250, time: addMinutes(TODAY, 1), note: 'Rent' },
        ],
      });
    }, 60000);
  });

  describe('matching rules', () => {
    it('merges each bank row into one row at most, nearest date first, planned rows first, and leaves it out of the sync listeners', async () => {
      const { accountId, sync } = await connectAkahu({
        items: [{ _id: 'anchor', amount: -12.34, date: noon({ daysAgo: 20 }), description: 'ANCHOR' }],
      });
      const [, otherCategory] = await helpers.getCategoriesList();

      const [far, near, twin1, twin2, outside, income] = await createManualRows({
        accountId,
        rows: [
          { amount: 30, time: noon({ daysAgo: 6 }), note: 'Far' },
          { amount: 30, time: noon({ daysAgo: 2 }), note: 'Near' },
          { amount: 75, time: noon({ daysAgo: 3 }), note: 'Twin' },
          { amount: 75, time: noon({ daysAgo: 3 }), note: 'Twin' },
          { amount: 60, time: noon({ daysAgo: 15 }), note: 'Outside the window' },
          { amount: 60, time: noon({ daysAgo: 1 }), note: 'Income', transactionType: TRANSACTION_TYPES.income },
        ],
      });
      await helpers.updateTransaction({ id: near! as RecordId, payload: { categoryId: otherCategory!.id } });
      const [plan] = await helpers.createPlannedTransaction({
        payload: {
          accountId: accountId as RecordId,
          amount: 99,
          time: noon({ daysAgo: 1 }).toISOString(),
          note: 'Plan',
        },
        raw: true,
      });
      const [planRival] = await createManualRows({
        accountId,
        rows: [{ amount: 99, time: noon({ daysAgo: 1 }), note: 'Typed next to the plan' }],
      });
      const {
        newTransactionIds: [fileImported],
      } = await helpers.statementExecuteImportAndWait({
        payload: {
          accountId: accountId as RecordId,
          transactions: [
            {
              date: format(noon({ daysAgo: 2 }), 'yyyy-MM-dd HH:mm:ss'),
              description: 'From a file',
              amount: 44,
              type: 'expense',
            },
          ],
          skipIndices: [],
        },
      });
      const member = await helpers.provisionSecondUserWithBaseCurrency();
      const invitation = await helpers.createShareInvitation({
        inviteeEmail: member.email,
        resourceType: RESOURCE_TYPES.account,
        resourceId: accountId,
        permission: SHARE_PERMISSIONS.write,
        raw: true,
      });
      const memberRow = await helpers.asUser({
        cookies: member.cookies,
        fn: async () => {
          await helpers.acceptShareInvitation({ token: invitation.token, raw: true });
          const [tx] = await helpers.createTransaction({
            payload: helpers.buildTransactionPayload({
              accountId: accountId as RecordId,
              amount: 55,
              time: noon({ daysAgo: 2 }).toISOString(),
              note: 'Typed by a member',
            }),
            raw: true,
          });
          return tx!;
        },
      });

      const emitSpy = jest.spyOn(eventBus, 'emit');
      const items: AkahuItem[] = [
        { _id: 'anchor', amount: -12.34, date: noon({ daysAgo: 20 }), description: 'ANCHOR' },
        { _id: 'bank_30', amount: -30, date: noon({ daysAgo: 1 }), description: 'SHOP' },
        // Two identical bank rows in one sync: the second one may not claim the same manual row.
        { _id: 'bank_75_a', amount: -75, date: noon({ daysAgo: 3 }), description: 'TWIN' },
        { _id: 'bank_75_b', amount: -75, date: noon({ daysAgo: 3 }), description: 'TWIN' },
        { _id: 'bank_75_c', amount: -75, date: noon({ daysAgo: 3 }), description: 'TWIN' },
        { _id: 'bank_60', amount: -60, date: noon({ daysAgo: 1 }), description: 'EXPENSE NOT INCOME' },
        { _id: 'bank_99', amount: -99, date: noon({ daysAgo: 1 }), description: 'PLAN' },
        { _id: 'bank_44', amount: -44, date: noon({ daysAgo: 1 }), description: 'FILE ROW' },
        { _id: 'bank_55', amount: -55, date: noon({ daysAgo: 1 }), description: 'MEMBER ROW' },
      ];
      let emitted: string[] = [];
      try {
        await sync({ items });
        await helpers.sleep(500);
        emitted = emitSpy.mock.calls
          .filter((call) => call[0] === DOMAIN_EVENTS.TRANSACTIONS_SYNCED)
          .flatMap((call) => (call[1] as { transactionIds: string[] }).transactionIds);
      } finally {
        emitSpy.mockRestore();
      }

      const rows = await listRows({ accountId });
      const byId = (id: string) => rows.find((row) => row.id === id)!;
      const byOriginalId = (originalId: string) => rows.filter((row) => row.originalId === originalId);

      expect({ near: byId(near!).originalId, far: byId(far!).originalId }).toEqual({ near: 'bank_30', far: null });
      expect(byId(near!)).toMatchObject({
        accountType: ACCOUNT_TYPES.akahu,
        categoryId: otherCategory!.id,
        note: 'Near | SHOP',
        manualMatch: { matchedAt: expect.any(String) },
      });
      expect(new Date(byId(near!).time).toISOString()).toBe(noon({ daysAgo: 1 }).toISOString());
      expect([byId(twin1!).originalId, byId(twin2!).originalId].toSorted()).toEqual(['bank_75_a', 'bank_75_b']);
      expect(byOriginalId('bank_75_c')).toHaveLength(1);
      expect(byOriginalId('bank_75_c')[0]!.manualMatch).toBeNull();
      expect(byId(outside!).originalId).toBeNull();
      expect(byId(income!).originalId).toBeNull();
      expect(byOriginalId('bank_60')).toHaveLength(1);
      expect(byId(plan!.id)).toMatchObject({ originalId: 'bank_99', isPlanned: false, manualMatch: null });
      expect(byId(planRival!).originalId).toBeNull();
      // A file-imported row is a candidate; a household member's row never is.
      expect([byId(fileImported!).originalId, byId(memberRow.id).originalId]).toEqual(['bank_44', null]);
      expect([byOriginalId('bank_44').length, byOriginalId('bank_55').length]).toEqual([1, 1]);

      const mergedIds = [near!, twin1!, twin2!, plan!.id, fileImported!];
      expect(emitted.filter((id) => mergedIds.includes(id))).toEqual([]);
      expect(emitted).toContain(byOriginalId('bank_75_c')[0]!.id);

      // A repeated sync of the same feed changes nothing.
      await sync({ items });
      expect(await listRows({ accountId })).toHaveLength(rows.length);
    }, 30000);

    it('merges a transfer leg, a split row and a message-import row, keeping their links', async () => {
      const { accountId, sync } = await connectAkahu({
        items: [{ _id: 'anchor', amount: -12.34, date: noon({ daysAgo: 20 }), description: 'ANCHOR' }],
      });
      const cash = await helpers.createAccount({ raw: true });
      const categories = await helpers.getCategoriesList();

      const [fromLeg, toLeg] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: accountId as RecordId,
          amount: 100,
          destinationAmount: 100,
          destinationAccountId: cash.id,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
          time: noon({ daysAgo: 2 }).toISOString(),
          note: 'To cash',
        }),
        raw: true,
      });
      const [split] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: accountId as RecordId,
          amount: 80,
          time: noon({ daysAgo: 2 }).toISOString(),
          splits: [{ categoryId: categories[1]!.id, amount: 30 }],
        }),
        raw: true,
      });
      const [phone] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({
            accountId: accountId as RecordId,
            amount: 9.99,
            time: noon({ daysAgo: 2 }).toISOString(),
          }),
          importSource: 'message-import',
        } as never,
        raw: true,
      });
      const [shared] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: accountId as RecordId,
          amount: 70,
          time: noon({ daysAgo: 2 }).toISOString(),
          paymentLegs: [{ accountId: cash.id, amount: 30, paymentAmount: 30 }],
        }),
        raw: true,
      });
      const partTime = async () => {
        const cashRows = await listRows({ accountId: cash.id });
        return new Date(cashRows.find((row) => row.paymentParentId === shared!.id)!.time).toISOString();
      };

      const { currencyCode } = await helpers.readAccount({ accountId });
      const subscription = await helpers.createSubscription({
        name: 'Streaming',
        frequency: SUBSCRIPTION_FREQUENCIES.monthly,
        startDate: dayKey({ daysAgo: 2 }),
        dueDate: dayKey({ daysAgo: 2 }),
        accountId,
        categoryId: global.DEFAULT_CATEGORY_ID,
        expectedAmount: 45,
        expectedCurrencyCode: currencyCode,
        raw: true,
      });
      const period = await helpers.getOpenSubscriptionPeriod({ id: subscription.id });
      const paid = await helpers.markSubscriptionPeriodPaid({
        id: subscription.id,
        periodId: period.id,
        createTransaction: true,
        amount: 45,
        time: noon({ daysAgo: 2 }).toISOString(),
        raw: true,
      });

      await sync({
        items: [
          { _id: 'anchor', amount: -12.34, date: noon({ daysAgo: 20 }), description: 'ANCHOR' },
          { _id: 'bank_100', amount: -100, date: noon({ daysAgo: 1 }), description: 'ATM' },
          { _id: 'bank_80', amount: -80, date: noon({ daysAgo: 1 }), description: 'GROCERIES' },
          { _id: 'bank_999', amount: -9.99, date: noon({ daysAgo: 1 }), description: 'APP STORE' },
          { _id: 'bank_70', amount: -70, date: noon({ daysAgo: 1 }), description: 'MARKET' },
          { _id: 'bank_45', amount: -45, date: noon({ daysAgo: 1 }), description: 'STREAMING' },
        ],
      });

      const leg = (await helpers.getTransactionById({ id: fromLeg!.id, raw: true }))!;
      expect(leg).toMatchObject({
        originalId: 'bank_100',
        transferId: fromLeg!.transferId,
        accountType: ACCOUNT_TYPES.akahu,
      });
      expect((await helpers.getTransactionById({ id: toLeg!.id, raw: true }))!.transferId).toBe(fromLeg!.transferId);
      const splitRow = (await helpers.getTransactionById({ id: split!.id, raw: true }))!;
      expect({ originalId: splitRow.originalId, splits: splitRow.splits?.length }).toEqual({
        originalId: 'bank_80',
        splits: 1,
      });
      expect((await helpers.getTransactionById({ id: phone!.id, raw: true }))!.originalId).toBe('bank_999');
      expect((await helpers.getTransactionById({ id: shared!.id, raw: true }))!.originalId).toBe('bank_70');
      expect(await partTime()).toBe(noon({ daysAgo: 1 }).toISOString());
      expect((await helpers.getTransactionById({ id: paid.transactionId!, raw: true }))!.originalId).toBe('bank_45');
      expect(await listRows({ accountId })).toHaveLength(6);

      // A matched payment is the bank's row: reverting the period detaches it and keeps it.
      const reverted = await helpers.revertSubscriptionPeriod({ id: subscription.id, periodId: period.id });
      expect(reverted.statusCode).toBe(200);
      expect(reverted.body.response.transactionId).toBeNull();
      expect(await helpers.getTransactionById({ id: paid.transactionId!, raw: true })).toMatchObject({
        originalId: 'bank_45',
        accountType: ACCOUNT_TYPES.akahu,
      });

      // Unmatch keeps the links on the user's row, the bank row comes back on its own.
      const { transaction, bankTransaction } = await helpers.unmatchTransaction({ id: fromLeg!.id, raw: true });
      expect(transaction).toMatchObject({
        id: fromLeg!.id,
        accountType: ACCOUNT_TYPES.system,
        originalId: null,
        transferId: fromLeg!.transferId,
        note: 'To cash',
        manualMatch: null,
      });
      expect(new Date(transaction.time).toISOString()).toBe(noon({ daysAgo: 2 }).toISOString());
      expect(bankTransaction).toMatchObject({
        originalId: 'bank_100',
        accountType: ACCOUNT_TYPES.akahu,
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        amount: 100,
        note: 'ATM',
      });

      const unmatchedSplit = await helpers.unmatchTransaction({ id: split!.id, raw: true });
      expect(
        unmatchedSplit.transaction.splits ?? (await helpers.getTransactionById({ id: split!.id, raw: true }))!.splits,
      ).toHaveLength(1);
      const unmatchedPhone = await helpers.unmatchTransaction({ id: phone!.id, raw: true });
      expect(unmatchedPhone.transaction.originalId).toBeNull();
      await helpers.unmatchTransaction({ id: shared!.id, raw: true });
      expect(await partTime()).toBe(noon({ daysAgo: 2 }).toISOString());
      expect(await listRows({ accountId })).toHaveLength(10);
    }, 30000);
  });

  describe('POST /transactions/:id/unmatch', () => {
    it('restores what the merge replaced, keeps later edits, and refuses rows it cannot split', async () => {
      const { accountId, sync } = await connectAkahu({
        items: [{ _id: 'anchor', amount: -12.34, date: noon({ daysAgo: 20 }), description: 'ANCHOR' }],
      });
      const [, otherCategory] = await helpers.getCategoriesList();
      const cafe = await helpers.createPayee({ payload: { name: 'Lunch Cafe' }, raw: true });
      const [kept, edited] = await createManualRows({
        accountId,
        rows: [
          { amount: 12.5, time: noon({ daysAgo: 3 }), note: 'Lunch' },
          { amount: 40, time: noon({ daysAgo: 3 }), note: 'Books' },
        ],
      });
      const items: AkahuItem[] = [
        { _id: 'anchor', amount: -12.34, date: noon({ daysAgo: 20 }), description: 'ANCHOR' },
        {
          _id: 'bank_lunch',
          amount: -12.5,
          date: noon({ daysAgo: 1 }),
          description: 'CAFE',
          merchant: { _id: 'merchant_cafe', name: 'Lunch Cafe' },
        },
        { _id: 'bank_books', amount: -40, date: noon({ daysAgo: 1 }), description: 'BOOKSHOP' },
      ];
      await sync({ items });

      // Empty state: a row nothing merged into.
      const anchor = (await listRows({ accountId })).find((row) => row.originalId === 'anchor')!;
      const cases = [
        { name: 'bank row without a match', id: anchor.id, status: 422 },
        { name: 'missing row', id: '00000000-0000-7000-8000-000000000000', status: 404 },
        { name: 'invalid id', id: 'nope', status: 422 },
      ];
      for (const c of cases) {
        const res = await helpers.unmatchTransaction({ id: c.id });
        expect({ case: c.name, status: res.statusCode }).toEqual({ case: c.name, status: c.status });
      }

      const stranger = await helpers.provisionSecondUserWithBaseCurrency();
      const foreign = await helpers.asUser({
        cookies: stranger.cookies,
        fn: () => helpers.unmatchTransaction({ id: kept! }),
      });
      expect(foreign.statusCode).toBe(404);
      const stillMatched = (await helpers.getTransactionById({ id: kept!, raw: true }))!;
      expect({ matched: !!stillMatched.manualMatch, payeeId: stillMatched.payeeId }).toEqual({
        matched: true,
        payeeId: cafe.id,
      });

      await helpers.updateTransaction({
        id: edited! as RecordId,
        payload: { note: 'My books', categoryId: otherCategory!.id },
      });

      // The split is committed before the sync listeners run, so a listener failure still answers 200.
      const emit = eventBus.emit.bind(eventBus);
      const emitSpy = jest.spyOn(eventBus, 'emit').mockImplementation((event, ...args) => {
        if (event === DOMAIN_EVENTS.TRANSACTIONS_SYNCED) throw new Error('Sync listener failed');
        return emit(event, ...args);
      });
      let unmatched: Awaited<ReturnType<typeof helpers.unmatchTransaction>>;
      try {
        unmatched = await helpers.unmatchTransaction({ id: kept! });
      } finally {
        emitSpy.mockRestore();
      }
      expect(unmatched.statusCode).toBe(200);
      const first = helpers.extractResponse(unmatched);
      expect(first.transaction).toMatchObject({
        note: 'Lunch',
        amount: 12.5,
        accountType: ACCOUNT_TYPES.system,
        payeeId: null,
      });
      expect(new Date(first.transaction.time).toISOString()).toBe(noon({ daysAgo: 3 }).toISOString());
      expect(first.bankTransaction).toMatchObject({ originalId: 'bank_lunch', payeeId: cafe.id });

      const second = await helpers.unmatchTransaction({ id: edited!, raw: true });
      expect(second.transaction).toMatchObject({ note: 'My books', categoryId: otherCategory!.id });
      expect(second.bankTransaction).toMatchObject({ note: 'BOOKSHOP', originalId: 'bank_books' });

      // Once split, the row is no longer a match, and the next sync leaves both rows alone.
      expect((await helpers.unmatchTransaction({ id: kept! })).statusCode).toBe(422);
      await sync({ items });
      const rows = await listRows({ accountId });
      expect(rows).toHaveLength(5);
      expect(rows.filter((row) => row.manualMatch)).toEqual([]);
    }, 30000);
  });
});
