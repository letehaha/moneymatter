import {
  ACCOUNT_TYPES,
  BANK_PROVIDER_TYPE,
  RESOURCE_TYPES,
  type RecordId,
  SHARE_PERMISSIONS,
  TRANSACTION_TYPES,
  asDecimal,
} from '@bt/shared/types';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as posthog from '@js/utils/posthog';
import { runBalanceRevalueSweep } from '@root/crons/balance-revalue-sweep';
import * as helpers from '@tests/helpers';
import { useSelfHost } from '@tests/helpers/self-host';
import { MOCK_IDENTIFICATION_HASH_1 } from '@tests/mocks/enablebanking/data';
import { getMockedLunchFlowAccounts } from '@tests/mocks/lunchflow/data';
import {
  LUNCHFLOW_BASE_URL,
  getLunchFlowAccountsMock,
  getLunchFlowTransactionsMock,
} from '@tests/mocks/lunchflow/mock-api';
import { getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import { getMockedWalutomatHistory } from '@tests/mocks/walutomat/data';
import { getWalutomatBalancesMock, getWalutomatHistoryMock } from '@tests/mocks/walutomat/mock-api';
import { addHours, addSeconds, format, startOfDay, subDays } from 'date-fns';
import { HttpResponse, http } from 'msw';

const TODAY = startOfDay(new Date());
const dayStart = ({ daysAgo }: { daysAgo: number }) => subDays(TODAY, daysAgo);
const noon = ({ daysAgo }: { daysAgo: number }) => addHours(dayStart({ daysAgo }), 12);
const dayKey = ({ daysAgo }: { daysAgo: number }) => format(dayStart({ daysAgo }), 'yyyy-MM-dd');
const seamAt = ({ daysAgo }: { daysAgo: number }) => dayStart({ daysAgo }).toISOString();

/** What the chart reads on each day, oldest first. */
const chartFor = async ({ accountId, days }: { accountId: string; days: number[] }) => {
  const rows = await helpers.getBalanceHistory({ accountId, raw: true });
  return days.map((daysAgo) => helpers.balanceOn({ rows, date: dayStart({ daysAgo }) }));
};

/** Every stored Balances row from `daysAgo` on, which the bank owns once the seam sits there. */
const rowsFrom = async ({ accountId, daysAgo }: { accountId: string; daysAgo: number }) =>
  (await helpers.getBalanceHistory({ accountId, raw: true }))
    .map((row) => ({ date: helpers.dateKey({ date: row.date }), amount: row.amount }))
    .filter((row) => row.date >= dayKey({ daysAgo }))
    .toSorted((a, b) => a.date.localeCompare(b.date));

const asBaseCurrencyUser = async ({ currencyCode, fn }: { currencyCode: string; fn: () => Promise<void> }) => {
  const user = await helpers.provisionSecondUserWithBaseCurrency({ currencyCode });
  await helpers.asUser({ cookies: user.cookies, fn });
};

const syncAccount = ({ connectionId, accountId }: { connectionId: string; accountId: string }) =>
  helpers.makeRequest({
    method: 'post',
    url: `/bank-data-providers/connections/${connectionId}/sync-transactions`,
    payload: { accountId },
    raw: true,
  });

/** Providers of the `bank_first_sync_completed` events sent while `fn` runs. */
const firstSyncsDuring = async ({ fn }: { fn: () => Promise<void> }) => {
  const trackSpy = jest.spyOn(posthog, 'trackEvent').mockReturnValue(undefined);
  try {
    await fn();
    return trackSpy.mock.calls.flatMap(([{ event, properties }]) =>
      event === 'bank_first_sync_completed' ? [properties?.provider] : [],
    );
  } finally {
    trackSpy.mockRestore();
  }
};

const createManualRow = async ({
  accountId,
  daysAgo,
  amount,
}: {
  accountId: string;
  daysAgo: number;
  amount: number;
}) => {
  const [category] = await helpers.getCategoriesList();
  const [created] = await helpers.createTransaction({
    raw: true,
    payload: helpers.buildTransactionPayload({
      accountId: accountId as RecordId,
      amount,
      transactionType: TRANSACTION_TYPES.expense,
      time: noon({ daysAgo }).toISOString(),
      categoryId: category!.id as RecordId,
    }),
  });
  expect(created).toMatchObject({ accountId });
  return created;
};

const walutomatRow = ({ ts, amount }: { ts: Date; amount: string }) => ({
  ts: ts.toISOString(),
  operationAmount: amount,
});

/** Connects Walutomat's EUR wallet (1450.50 available) serving `history`, and waits for its first sync. */
const connectWalutomat = async ({ history }: { history: { ts: string; operationAmount: string }[] }) => {
  const { connectionId } = await helpers.walutomat.pair();
  global.mswMockServer.use(
    getWalutomatBalancesMock(),
    getWalutomatHistoryMock({
      response: getMockedWalutomatHistory({ amount: history.length, currency: 'EUR', overrides: history }),
      respectDateRange: true,
    }),
  );
  const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: ['wallet-eur'],
    raw: true,
  });
  return { connectionId, accountId: syncedAccounts[0]!.id as string };
};

const authorizedEnableBankingConnection = async () => {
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
  return { connectionId };
};

const connectEnableBanking = async () => {
  const { connectionId } = await authorizedEnableBankingConnection();
  const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: [MOCK_IDENTIFICATION_HASH_1],
    raw: true,
  });
  return { connectionId, accountId: syncedAccounts[0]!.id as string };
};

const ebRow = ({
  reference,
  amount,
  bookedDaysAgo,
  transactionDaysAgo,
  balanceAfter,
}: {
  reference: string;
  amount: string;
  bookedDaysAgo: number;
  transactionDaysAgo?: number;
  balanceAfter: string | null;
}) => ({
  entryReference: reference,
  amount,
  currency: 'EUR',
  isExpense: true,
  bookingDate: dayKey({ daysAgo: bookedDaysAgo }),
  valueDate: dayKey({ daysAgo: bookedDaysAgo }),
  ...(transactionDaysAgo !== undefined && { transactionDate: dayKey({ daysAgo: transactionDaysAgo }) }),
  balanceAfter,
});

/**
 * Booking day 5 closes at 970 after 1000 − 10 − 20, but its −10 row was made on day 6. Booking day 4
 * holds a −5 row also made on day 6, then day 3 a −30. By time, day 5 starts at 1000 − 10 − 5 = 985.
 */
const EB_LADDER = [
  ebRow({ reference: 'made-early', amount: '10.00', bookedDaysAgo: 5, transactionDaysAgo: 6, balanceAfter: '990.00' }),
  ebRow({ reference: 'closes-day', amount: '20.00', bookedDaysAgo: 5, balanceAfter: '970.00' }),
  ebRow({ reference: 'booked-late', amount: '5.00', bookedDaysAgo: 4, transactionDaysAgo: 6, balanceAfter: '965.00' }),
  ebRow({ reference: 'later', amount: '30.00', bookedDaysAgo: 3, balanceAfter: '935.00' }),
];

const connectMonobank = async ({ token, currency }: { token: string; currency: string }) => {
  // Own token per test: the token hash keys the queue lane, which other files' leftover jobs share.
  const { connectionId } = await helpers.monobank.pair(token);
  const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
  const external = accounts.find((account) => account.currency === currency)!;
  const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: [external.externalId],
    raw: true,
  });
  return { connectionId, accountId: syncedAccounts[0]!.id as string };
};

describe('Balance history of an account created by a bank connection', () => {
  it('derives the days before the connect day backwards from the bank balance, and a manual row there moves only earlier days', async () => {
    await asBaseCurrencyUser({
      currencyCode: 'EUR',
      fn: async () => {
        // Today's −10 landed before the connect, so the day started at 1450.50 + 10.
        const { accountId } = await connectWalutomat({
          history: [
            walutomatRow({ ts: addSeconds(TODAY, 1), amount: '-10.00' }),
            walutomatRow({ ts: noon({ daysAgo: 3 }), amount: '40.00' }),
            walutomatRow({ ts: noon({ daysAgo: 5 }), amount: '-100.00' }),
            walutomatRow({ ts: noon({ daysAgo: 10 }), amount: '-25.00' }),
          ],
        });

        const days = [11, 10, 6, 5, 4, 3, 2, 1, 0];
        const connected = await helpers.readAccount({ accountId });
        expect(connected).toMatchObject({
          bankSeamAt: seamAt({ daysAgo: 0 }),
          initialBalance: 1545.5,
          currentBalance: 1450.5,
          canRebuildBalanceHistory: false,
        });
        const history = await chartFor({ accountId, days });
        expect(history).toEqual([1545.5, 1520.5, 1520.5, 1420.5, 1420.5, 1460.5, 1460.5, 1460.5, 1450.5]);

        const manualRow = await createManualRow({ accountId, daysAgo: 4, amount: 30 });
        expect(manualRow.accountType).toBe(ACCOUNT_TYPES.system);
        expect(await chartFor({ accountId, days })).toEqual([
          1575.5, 1550.5, 1550.5, 1450.5, 1420.5, 1460.5, 1460.5, 1460.5, 1450.5,
        ]);
        expect(await helpers.readAccount({ accountId })).toMatchObject({
          initialBalance: 1575.5,
          currentBalance: 1450.5,
        });

        expect((await helpers.deleteTransaction({ id: manualRow.id })).statusCode).toBe(200);
        expect(await chartFor({ accountId, days })).toEqual(history);
        expect(await helpers.readAccount({ accountId })).toMatchObject({ initialBalance: 1545.5 });
      },
    });
  });

  it('starts a Monobank seam at the earliest bank row and moves it back when a load period brings older rows', async () => {
    const seamMove = async () => {
      // Each Monobank row carries the balance after it, in cents.
      const rows = [
        helpers.monobank.buildTransaction({ time: noon({ daysAgo: 5 }), amount: -10000, balance: 90000 }),
        helpers.monobank.buildTransaction({ time: noon({ daysAgo: 3 }), amount: -20000, balance: 70000 }),
      ];
      global.mswMockServer.use(getMonobankTransactionsMock({ response: rows, respectDateRange: true }));
      const { connectionId, accountId } = await connectMonobank({
        token: 'bank-history-seam-load-period',
        currency: 'UAH',
      });
      expect(await helpers.readAccount({ accountId })).toMatchObject({
        bankSeamAt: seamAt({ daysAgo: 5 }),
        initialBalance: 1000,
        currentBalance: 700,
      });

      // Dated before the seam, then left inside the range the older chunk hands to the bank.
      await createManualRow({ accountId, daysAgo: 8, amount: 30 });
      const days = [13, 12, 9, 8, 5, 3, 0];
      expect(await chartFor({ accountId, days })).toEqual([0, 0, 1030, 1000, 900, 700, 700]);
      // A planned row carries the bank's type too, yet the bank owns no balance on its day.
      const [category] = await helpers.getCategoriesList();
      const [plan] = await helpers.createPlannedTransaction({
        payload: {
          accountId: accountId as RecordId,
          amount: 40,
          time: noon({ daysAgo: 9 }).toISOString(),
          categoryId: category!.id as RecordId,
        },
        raw: true,
      });
      expect(plan).toMatchObject({ isPlanned: true, accountType: ACCOUNT_TYPES.monobank });
      expect(await chartFor({ accountId, days })).toEqual([0, 0, 1030, 1000, 900, 700, 700]);

      const older = helpers.monobank.buildTransaction({
        time: noon({ daysAgo: 12 }),
        amount: -5000,
        balance: 100000,
      });
      global.mswMockServer.use(getMonobankTransactionsMock({ response: [older, ...rows], respectDateRange: true }));
      const { jobGroupId } = await helpers.bankDataProviders.loadTransactionsForPeriod({
        connectionId,
        accountId,
        from: dayStart({ daysAgo: 14 }).toISOString(),
        to: dayStart({ daysAgo: 10 }).toISOString(),
        raw: true,
      });
      await helpers.bankDataProviders.waitForSyncJobsToComplete({ connectionId, jobGroupId });

      expect(await helpers.readAccount({ accountId })).toMatchObject({
        bankSeamAt: seamAt({ daysAgo: 12 }),
        initialBalance: 1050,
        currentBalance: 700,
      });
      expect(await chartFor({ accountId, days })).toEqual([0, 1000, 1000, 1000, 900, 700, 700]);
    };
    // Older rows move the seam, but they are not another first sync.
    expect(await firstSyncsDuring({ fn: () => asBaseCurrencyUser({ currencyCode: 'UAH', fn: seamMove }) })).toEqual([
      'monobank',
    ]);
  });

  describe('Enable Banking', () => {
    useSelfHost();

    beforeEach(() => {
      helpers.enablebanking.resetSessionCounter();
    });

    afterEach(() => {
      helpers.enablebanking.resetTransactionConfig();
    });

    it('starts the seam at the earliest booking day that closes, splitting its rows by time, and keeps it on later syncs', async () => {
      await asBaseCurrencyUser({
        currencyCode: 'EUR',
        fn: async () => {
          // Some ASPSPs send a booking date with a time part.
          helpers.enablebanking.setFixedTransactions(
            EB_LADDER.map((row) =>
              row.bookingDate === dayKey({ daysAgo: 5 })
                ? { ...row, bookingDate: `${row.bookingDate}T00:00:00Z` }
                : row,
            ),
          );
          const { connectionId, accountId } = await connectEnableBanking();

          expect(await helpers.readAccount({ accountId })).toMatchObject({
            bankSeamAt: seamAt({ daysAgo: 5 }),
            initialBalance: 1000,
          });
          expect(await helpers.readAccountExternalData({ accountId })).toMatchObject({
            balanceHistory: { startsOn: dayKey({ daysAgo: 5 }) },
          });
          const days = [7, 6, 5, 4, 3];
          const history = await chartFor({ accountId, days });
          expect(history).toEqual([1000, 985, 970, 965, 935]);

          await syncAccount({ connectionId, accountId });
          expect(await helpers.readAccount({ accountId })).toMatchObject({ bankSeamAt: seamAt({ daysAgo: 5 }) });
          expect(await chartFor({ accountId, days })).toEqual(history);
          expect((await helpers.bankDataProviders.getAccountsSyncStatus({ raw: true })).summary.failed).toBe(0);
        },
      });
    });

    it('falls back to the connect day when the bank reports no running balances', async () => {
      await asBaseCurrencyUser({
        currencyCode: 'EUR',
        fn: async () => {
          helpers.enablebanking.setFixedTransactions([
            ebRow({ reference: 'a', amount: '25.00', bookedDaysAgo: 5, balanceAfter: null }),
            ebRow({ reference: 'b', amount: '25.00', bookedDaysAgo: 2, balanceAfter: null }),
          ]);
          const { accountId } = await connectEnableBanking();

          // The mocked bank reports 1523.45 at connect.
          expect(await helpers.readAccount({ accountId })).toMatchObject({
            bankSeamAt: seamAt({ daysAgo: 0 }),
            initialBalance: 1573.45,
          });
          expect(await chartFor({ accountId, days: [6, 5, 2] })).toEqual([1573.45, 1548.45, 1523.45]);
        },
      });
    });

    it('leaves every row from the seam on to the bank when the nightly sweep runs, foreign currencies included', async () => {
      helpers.enablebanking.setFixedTransactions(EB_LADDER);
      const enableBanking = await connectEnableBanking();

      const monobankRows = [
        helpers.monobank.buildTransaction({ time: noon({ daysAgo: 5 }), amount: -10000, balance: 90000 }),
        helpers.monobank.buildTransaction({ time: noon({ daysAgo: 3 }), amount: -20000, balance: 70000 }),
      ];
      global.mswMockServer.use(getMonobankTransactionsMock({ response: monobankRows, respectDateRange: true }));
      const monobank = await connectMonobank({ token: 'bank-history-seam-sweep', currency: 'USD' });
      await createManualRow({ accountId: monobank.accountId, daysAgo: 8, amount: 30 });

      const accounts = [
        { accountId: enableBanking.accountId, seamDaysAgo: 5 },
        { accountId: monobank.accountId, seamDaysAgo: 5 },
      ];
      const before = await Promise.all(
        accounts.map(async ({ accountId, seamDaysAgo }) => ({
          seam: (await helpers.readAccount({ accountId })).bankSeamAt,
          rows: await rowsFrom({ accountId, daysAgo: seamDaysAgo }),
        })),
      );
      expect(before.map(({ seam }) => seam)).toEqual([seamAt({ daysAgo: 5 }), seamAt({ daysAgo: 5 })]);

      const result = await runBalanceRevalueSweep();
      expect(result.errors).toEqual([]);

      for (const [index, { accountId, seamDaysAgo }] of accounts.entries()) {
        expect(await rowsFrom({ accountId, daysAgo: seamDaysAgo })).toEqual(before[index]!.rows);
      }
    });
  });

  it('ends an unlink and relink with a link-day seam and no balance-history key, also when unlinked before its first stamp', async () => {
    const { connectionId, accountId } = await connectWalutomat({
      history: [walutomatRow({ ts: noon({ daysAgo: 5 }), amount: '-100.00' })],
    });
    expect((await helpers.readAccount({ accountId })).bankSeamAt).toBe(seamAt({ daysAgo: 0 }));

    const relink = async () => {
      expect((await helpers.unlinkAccountFromBankConnection({ id: accountId, raw: false })).statusCode).toBe(200);
      expect(await helpers.readAccountExternalData({ accountId })).not.toHaveProperty('balanceHistory');
      await helpers.bankDataProviders.connectSelectedAccounts({
        connectionId,
        accountExternalIds: ['wallet-eur'],
        raw: true,
      });
      const externalData = await helpers.readAccountExternalData({ accountId });
      expect(externalData).not.toHaveProperty('balanceHistory');
      expect(externalData.bankConnection).toMatchObject({
        balanceReconciliation: { pendingAbsorb: false },
      });
      expect((await helpers.readAccount({ accountId })).bankSeamAt).toBe(seamAt({ daysAgo: 0 }));
    };
    await relink();

    // A failing first sync never stamps the seam.
    const fresh = await asFreshWalutomatAccountAwaitingStamp();
    expect(await helpers.readAccount({ accountId: fresh.accountId })).toMatchObject({
      bankSeamAt: null,
      canRebuildBalanceHistory: false,
    });
    const refused = await helpers.rebuildBalanceHistory({ id: fresh.accountId });
    expect(refused.statusCode).toBe(ERROR_CODES.ValidationError);
    expect((await helpers.unlinkAccountFromBankConnection({ id: fresh.accountId, raw: false })).statusCode).toBe(200);
    expect(await helpers.readAccountExternalData({ accountId: fresh.accountId })).not.toHaveProperty('balanceHistory');
  });

  it('keeps backfilling a bank-created account whose seam holds no bank rows yet', async () => {
    const { connectionId, accountId } = await connectWalutomat({ history: [] });
    expect((await helpers.readAccount({ accountId })).bankSeamAt).toBe(seamAt({ daysAgo: 0 }));

    const history = getMockedWalutomatHistory({
      amount: 1,
      currency: 'EUR',
      overrides: [walutomatRow({ ts: noon({ daysAgo: 5 }), amount: '-100.00' })],
    });
    global.mswMockServer.use(getWalutomatHistoryMock({ response: history, respectDateRange: true }));
    await syncAccount({ connectionId, accountId });

    const rows = await helpers.getTransactions({ accountIds: [accountId], raw: true });
    expect(rows.map((tx) => tx.originalId)).toEqual([history[0]!.transactionId]);
    expect(await helpers.readAccount({ accountId })).toMatchObject({ initialBalance: 1550.5 });
  });

  describe('a balance missing or zero at connect', () => {
    const connectLunchFlow = async ({ connectBalance }: { connectBalance: number | null }) => {
      const { connectionId } = await helpers.lunchflow.pair();
      let balanceCalls = 0;
      // Without a balance the account's own currency must say what it is held in.
      const [checking] = getMockedLunchFlowAccounts().accounts;
      global.mswMockServer.use(
        getLunchFlowAccountsMock({ response: { accounts: [{ ...checking!, currency: 'USD' }], total: 1 } }),
        getLunchFlowTransactionsMock({
          response: {
            transactions: [
              {
                id: 'today',
                accountId: 1001,
                amount: asDecimal(-5),
                currency: 'USD',
                date: addSeconds(TODAY, 1).toISOString(),
                merchant: 'Shop',
                description: 'Today',
                isPending: false,
              },
              {
                id: 'earlier',
                accountId: 1001,
                amount: asDecimal(-20),
                currency: 'USD',
                date: noon({ daysAgo: 3 }).toISOString(),
                merchant: 'Shop',
                description: 'Earlier',
                isPending: false,
              },
            ],
            total: 2,
          },
        }),
        http.get(`${LUNCHFLOW_BASE_URL}/accounts/1001/balance`, () => {
          balanceCalls += 1;
          if (balanceCalls > 1) return HttpResponse.json({ balance: { amount: asDecimal(1523.45), currency: 'USD' } });
          return connectBalance === null
            ? HttpResponse.json({ error: 'unavailable' }, { status: 500 })
            : HttpResponse.json({ balance: { amount: asDecimal(connectBalance), currency: 'USD' } });
        }),
      );
      const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
        connectionId,
        accountExternalIds: ['1001'],
        raw: true,
      });
      return syncedAccounts[0]!.id as string;
    };

    it('anchors on the synced bank balance when the bank omitted it at connect', async () => {
      const accountId = await connectLunchFlow({ connectBalance: null });
      expect(await helpers.readAccount({ accountId })).toMatchObject({
        bankSeamAt: seamAt({ daysAgo: 0 }),
        currentBalance: 1523.45,
        initialBalance: 1548.45,
      });
    });

    it('anchors on a real zero balance reported at connect', async () => {
      const accountId = await connectLunchFlow({ connectBalance: 0 });
      expect(await helpers.readAccount({ accountId })).toMatchObject({
        bankSeamAt: seamAt({ daysAgo: 0 }),
        currentBalance: 1523.45,
        initialBalance: 25,
      });
    });
  });

  describe('POST /accounts/:id/rebuild-balance-history', () => {
    it('stamps an existing bank-created account once, rebuilding only the days before its connect day', async () => {
      await asBaseCurrencyUser({
        currencyCode: 'EUR',
        fn: async () => {
          const { connectionId, accountId } = await connectWalutomat({ history: [] });
          await helpers.stripBalanceHistory({ accountId });
          await helpers.backdateAccountCreation({ accountId, createdAt: noon({ daysAgo: 5 }) });

          const legacy = await helpers.readAccount({ accountId });
          expect(legacy).toMatchObject({ bankSeamAt: null, canRebuildBalanceHistory: true, initialBalance: 1450.5 });

          // Synced like before seams existed: the rows land, nothing is stamped.
          global.mswMockServer.use(
            getWalutomatHistoryMock({
              response: getMockedWalutomatHistory({
                amount: 3,
                currency: 'EUR',
                overrides: [
                  walutomatRow({ ts: noon({ daysAgo: 8 }), amount: '-100.00' }),
                  walutomatRow({ ts: addHours(dayStart({ daysAgo: 5 }), 6), amount: '-10.00' }),
                  walutomatRow({ ts: noon({ daysAgo: 2 }), amount: '-20.00' }),
                ],
              }),
              respectDateRange: true,
            }),
          );
          await syncAccount({ connectionId, accountId });
          expect(await helpers.readAccount({ accountId })).toMatchObject({
            bankSeamAt: null,
            canRebuildBalanceHistory: true,
            initialBalance: 1450.5,
          });
          expect(await helpers.readAccountExternalData({ accountId })).not.toHaveProperty('balanceHistory');

          // Reconnected without a link day: its first Balances row no longer marks the connect.
          await helpers.patchAccountExternalData({
            accountId,
            patch: { connectionHistory: { lastDisconnectedAt: 'x' } },
          });
          expect((await helpers.readAccount({ accountId })).canRebuildBalanceHistory).toBe(false);
          expect((await helpers.rebuildBalanceHistory({ id: accountId })).statusCode).toBe(ERROR_CODES.ValidationError);
          await helpers.patchAccountExternalData({ accountId, patch: { connectionHistory: undefined } });

          // Another user's account does not exist for the caller.
          await asBaseCurrencyUser({
            currencyCode: 'EUR',
            fn: async () => {
              expect((await helpers.rebuildBalanceHistory({ id: accountId })).statusCode).toBe(
                ERROR_CODES.NotFoundError,
              );
            },
          });

          const bankDays = await rowsFrom({ accountId, daysAgo: 5 });
          let rebuilt: Awaited<ReturnType<typeof helpers.readAccount>>;
          const firstSyncs = await firstSyncsDuring({
            fn: async () => {
              rebuilt = await helpers.rebuildBalanceHistory({ id: accountId, raw: true });
            },
          });
          expect(firstSyncs).toEqual([]);
          // The −10 before the connect moment is in the connect balance: 1450.50 + 10 at the start of day 5.
          expect(rebuilt!).toMatchObject({
            bankSeamAt: seamAt({ daysAgo: 5 }),
            initialBalance: 1560.5,
            canRebuildBalanceHistory: false,
          });
          expect(await rowsFrom({ accountId, daysAgo: 5 })).toEqual(bankDays);
          expect(await chartFor({ accountId, days: [9, 8, 6] })).toEqual([1560.5, 1460.5, 1460.5]);
          expect(await helpers.readAccountExternalData({ accountId })).toMatchObject({
            balanceHistory: { startsOn: dayKey({ daysAgo: 5 }), connectBalanceReported: true },
          });

          expect((await helpers.rebuildBalanceHistory({ id: accountId })).statusCode).toBe(ERROR_CODES.ValidationError);
        },
      });
    });

    it('counts a date-only row of the connect day in the connect balance, also when connected before the hour it is stored at', async () => {
      const bankRow = ({ id, amount, date }: { id: string; amount: number; date: string }) => ({
        id,
        accountId: 1001,
        amount: asDecimal(amount),
        currency: 'USD',
        date,
        merchant: 'Shop',
        description: id,
        isPending: false,
      });

      for (const { timezone, connectedAt, seamDaysAgo } of [
        { timezone: 'UTC', connectedAt: addHours(dayStart({ daysAgo: 5 }), 6), seamDaysAgo: 5 },
        // Already day 5 in Auckland, still day 6 in UTC.
        { timezone: 'Pacific/Auckland', connectedAt: addHours(dayStart({ daysAgo: 6 }), 22), seamDaysAgo: 6 },
      ]) {
        await asBaseCurrencyUser({
          currencyCode: 'USD',
          fn: async () => {
            await helpers.patchUserSettings({ patch: { timezone }, raw: true });
            const { connectionId } = await helpers.lunchflow.pair();
            global.mswMockServer.use(getLunchFlowTransactionsMock({ response: { transactions: [], total: 0 } }));
            const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
              connectionId,
              accountExternalIds: ['1001'],
              raw: true,
            });
            const accountId = syncedAccounts[0]!.id as string;
            await helpers.stripBalanceHistory({ accountId });
            await helpers.backdateAccountCreation({ accountId, createdAt: connectedAt });

            global.mswMockServer.use(
              getLunchFlowTransactionsMock({
                response: {
                  transactions: [
                    bankRow({ id: 'date-only', amount: -10, date: dayKey({ daysAgo: 5 }) }),
                    bankRow({
                      id: 'timed-after-connect',
                      amount: -7,
                      date: addHours(dayStart({ daysAgo: 5 }), 20).toISOString(),
                    }),
                  ],
                  total: 2,
                },
              }),
            );
            await syncAccount({ connectionId, accountId });

            // The mocked bank reports 1523.45 at connect, with only the date-only −10 in it.
            expect(await helpers.rebuildBalanceHistory({ id: accountId, raw: true })).toMatchObject({
              bankSeamAt: seamAt({ daysAgo: seamDaysAgo }),
              initialBalance: 1533.45,
            });
          },
        });
      }
    });

    it('refuses a linked account, also while its absorb is pending, and never offers it to a share recipient', async () => {
      const linked = await helpers.createSeamAccount();
      expect((await helpers.readAccount({ accountId: linked.id })).canRebuildBalanceHistory).toBe(false);
      expect((await helpers.rebuildBalanceHistory({ id: linked.id })).statusCode).toBe(ERROR_CODES.ValidationError);

      await helpers.dropSeam({ accountId: linked.id });
      expect(await helpers.readAccount({ accountId: linked.id })).toMatchObject({
        bankSeamAt: null,
        canRebuildBalanceHistory: false,
      });
      expect((await helpers.rebuildBalanceHistory({ id: linked.id })).statusCode).toBe(ERROR_CODES.ValidationError);

      const manual = await helpers.createAccount({ payload: helpers.buildAccountPayload(), raw: true });
      expect((await helpers.rebuildBalanceHistory({ id: manual.id })).statusCode).toBe(ERROR_CODES.ValidationError);

      const { accountId } = await connectWalutomat({ history: [] });
      await helpers.stripBalanceHistory({ accountId });
      expect((await helpers.readAccount({ accountId })).canRebuildBalanceHistory).toBe(true);

      const recipient = await helpers.provisionSecondUserWithBaseCurrency();
      const invitation = await helpers.createShareInvitation({
        inviteeEmail: recipient.email,
        resourceType: RESOURCE_TYPES.account,
        resourceId: accountId,
        permission: SHARE_PERMISSIONS.manage,
        raw: true,
      });
      await helpers.asUser({
        cookies: recipient.cookies,
        fn: async () => {
          await helpers.acceptShareInvitation({ token: invitation.token, raw: true });
          const shared = (await helpers.getAccounts()).find((account) => account.id === accountId);
          expect(shared).toMatchObject({ canRebuildBalanceHistory: false });
          expect((await helpers.rebuildBalanceHistory({ id: accountId })).statusCode).toBe(ERROR_CODES.NotFoundError);
        },
      });
    });
  });
});

/** A Walutomat account whose first sync failed, so it still waits for its seam. */
async function asFreshWalutomatAccountAwaitingStamp() {
  const { connectionId } = await helpers.walutomat.pair();
  global.mswMockServer.use(
    getWalutomatBalancesMock(),
    http.get('https://api.walutomat.pl/api/v2.0.0/account/history', () =>
      HttpResponse.json({ success: false }, { status: 500 }),
    ),
  );
  const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: ['wallet-usd'],
    raw: true,
  });
  return { accountId: syncedAccounts[0]!.id as string };
}
