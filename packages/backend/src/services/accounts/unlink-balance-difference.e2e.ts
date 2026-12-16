import {
  ACCOUNT_STATUSES,
  BANK_PROVIDER_TYPE,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  asDecimal,
} from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import { connection } from '@models/connection';
import { runBalanceRevalueSweep } from '@root/crons/balance-revalue-sweep';
import * as helpers from '@tests/helpers';
import {
  LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
  VALID_LUNCHFLOW_API_KEY,
  getLunchFlowBalanceMock,
  getLunchFlowTransactionsMock,
} from '@tests/mocks/lunchflow/mock-api';
import { getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import { addHours, addMinutes, eachDayOfInterval, startOfDay, subDays } from 'date-fns';

/**
 * Manual rows typed while the bank owned the balance never moved it. Unlinking corrects the gap they
 * leave, so a manual account keeps `currentBalance = initialBalance + Σ live real rows` on the bank's figure.
 */

const TODAY = startOfDay(new Date());
const noon = ({ daysAgo }: { daysAgo: number }) => addHours(subDays(TODAY, daysAgo), 12);

const createRow = async ({
  accountId,
  amount,
  time,
  transactionType = TRANSACTION_TYPES.expense,
}: {
  accountId: string;
  amount: number;
  time: Date;
  transactionType?: TRANSACTION_TYPES;
}) => {
  const [category] = await helpers.getCategoriesList();
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: accountId as RecordId,
      categoryId: category!.id as RecordId,
      amount,
      transactionType,
      time: time.toISOString(),
    }),
    raw: true,
  });
  return tx!;
};

const ledgerOf = async ({ accountId }: { accountId: string }) => {
  const [account, rows] = await Promise.all([
    helpers.readAccount({ accountId }),
    helpers.getTransactions({ accountIds: [accountId], raw: true }),
  ]);
  const signed = (tx: (typeof rows)[number]) =>
    (tx.transactionType === TRANSACTION_TYPES.income ? 1 : -1) * Number(tx.amount);
  return {
    currentBalance: account.currentBalance,
    initialBalance: account.initialBalance,
    signedSum: rows.reduce((sum, tx) => sum + signed(tx), 0),
    adjustments: rows.filter((tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet).map(signed),
  };
};

const expectIdentity = async ({ accountId }: { accountId: string }) => {
  const ledger = await ledgerOf({ accountId });
  expect(ledger.currentBalance).toBeCloseTo(ledger.initialBalance + ledger.signedSum, 8);
};

describe('Correcting the balance difference on unlink', () => {
  it('previews the difference and the manual rows the bank never counted, then corrects exactly that', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        // Seam today, S = 1200. Six manual expenses of 10..60 on the seam day sum to 210.
        const account = await helpers.createSeamAccount();
        for (let index = 0; index < 6; index++) {
          await createRow({
            accountId: account.id,
            amount: (index + 1) * 10,
            time: addMinutes(addHours(TODAY, 1), index),
          });
        }
        // Before the seam a manual row moves only the opening balance, so it is counted already.
        await createRow({ accountId: account.id, amount: 5, time: noon({ daysAgo: 3 }) });

        const preview = await helpers.getUnlinkPreview({ id: account.id, raw: true });
        expect(preview).toMatchObject({
          difference: 210,
          manualTransactionsCount: 6,
          defaultResidualTarget: 'adjustment',
        });
        expect(preview.manualTransactions.map((tx) => tx.amount)).toEqual([60, 50, 40, 30, 20]);
        expect(preview.manualTransactions[0]).toMatchObject({ transactionType: TRANSACTION_TYPES.expense });
        expect(await helpers.getUnlinkPreview({ id: account.id, raw: true })).toEqual(preview);

        expect(
          (
            await helpers.unlinkAccountFromBankConnection({
              id: account.id,
              residualTarget: 'foo' as never,
              raw: false,
            })
          ).statusCode,
        ).toBe(ERROR_CODES.ValidationError);

        expect((await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: false })).statusCode).toBe(200);
        expect(await ledgerOf({ accountId: account.id })).toMatchObject({
          currentBalance: 1200,
          initialBalance: 1305,
          adjustments: [210],
        });
        await expectIdentity({ accountId: account.id });
        expect((await helpers.getUnlinkPreview({ id: account.id, raw: false })).statusCode).toBe(
          ERROR_CODES.ValidationError,
        );

        // Relinked to the same bank figure: the adjustment stays and nothing is corrected twice.
        await helpers.linkToLunchFlow({ accountId: account.id });
        expect(await helpers.getUnlinkPreview({ id: account.id, raw: true })).toEqual({
          difference: 0,
          manualTransactions: [],
          manualTransactionsCount: 0,
          defaultResidualTarget: 'adjustment',
        });
        await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });
        expect(await ledgerOf({ accountId: account.id })).toMatchObject({
          currentBalance: 1200,
          initialBalance: 1305,
          adjustments: [210],
        });

        // Without a difference nothing is asked and nothing is written.
        const clean = await helpers.createSeamAccount();
        expect(await helpers.getUnlinkPreview({ id: clean.id, raw: true })).toEqual({
          difference: 0,
          manualTransactions: [],
          manualTransactionsCount: 0,
          defaultResidualTarget: 'adjustment',
        });
        const cleanBefore = await ledgerOf({ accountId: clean.id });
        await helpers.unlinkAccountFromBankConnection({ id: clean.id, residualTarget: 'opening-balance', raw: true });
        expect(await ledgerOf({ accountId: clean.id })).toEqual(cleanBefore);

        const manual = await helpers.createAccount({ raw: true });
        expect((await helpers.getUnlinkPreview({ id: manual.id, raw: false })).statusCode).toBe(
          ERROR_CODES.ValidationError,
        );
      },
    });

    const foreign = await helpers.createSeamAccount();
    await createRow({ accountId: foreign.id, amount: 10, time: addHours(TODAY, 1) });
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        expect((await helpers.getUnlinkPreview({ id: foreign.id, raw: false })).statusCode).toBe(
          ERROR_CODES.NotFoundError,
        );
        expect((await helpers.unlinkAccountFromBankConnection({ id: foreign.id, raw: false })).statusCode).toBe(
          ERROR_CODES.NotFoundError,
        );
      },
    });
    expect((await helpers.getUnlinkPreview({ id: foreign.id, raw: true })).difference).toBe(10);
  });

  it('corrects on archive and on a whole-connection disconnect with the default adjustment', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const archived = await helpers.createSeamAccount();
        await createRow({ accountId: archived.id, amount: 30, time: addHours(TODAY, 1) });
        const response = await helpers.updateAccount({
          id: archived.id,
          payload: { status: ACCOUNT_STATUSES.archived },
        });
        expect(response.statusCode).toBe(200);
        expect(await ledgerOf({ accountId: archived.id })).toMatchObject({ currentBalance: 1200, adjustments: [30] });
        await expectIdentity({ accountId: archived.id });

        const account = await helpers.createAccount({
          payload: helpers.buildAccountPayload({ currencyCode: 'USD', initialBalance: 1000 }),
          raw: true,
        });
        const { connectionId } = await helpers.linkToLunchFlow({ accountId: account.id });
        await createRow({ accountId: account.id, amount: 40, time: addHours(TODAY, 1) });
        const disconnect = await helpers.bankDataProviders.disconnectProvider({ connectionId });
        expect(disconnect.statusCode).toBe(200);
        expect(await ledgerOf({ accountId: account.id })).toMatchObject({
          currentBalance: 1200,
          initialBalance: 1200,
          adjustments: [40],
        });
        await expectIdentity({ accountId: account.id });
      },
    });
  });

  it('moves the opening balance by default on a bank-created account without a seam', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const { connectionId } = await helpers.bankDataProviders.connectProvider({
          providerType: BANK_PROVIDER_TYPE.LUNCHFLOW,
          credentials: { apiKey: VALID_LUNCHFLOW_API_KEY },
          raw: true,
        });
        global.mswMockServer.use(
          getLunchFlowTransactionsMock({ response: { transactions: [], total: 0 } }),
          getLunchFlowBalanceMock({ response: { balance: { amount: asDecimal(1200), currency: 'USD' } } }),
        );
        const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
          connectionId,
          accountExternalIds: [LUNCHFLOW_EXTERNAL_ACCOUNT_ID],
          raw: true,
        });
        const accountId = syncedAccounts[0]!.id as string;
        await helpers.stripBalanceHistory({ accountId });
        // Manual rows of any date were never counted by a bank account without a seam.
        await createRow({ accountId, amount: 40, time: noon({ daysAgo: 5 }) });
        await createRow({ accountId, amount: 15, time: addHours(TODAY, 1) });

        const chart = async () => {
          const rows = await helpers.getBalanceHistory({ accountId, raw: true });
          return [6, 5, 0].map((daysAgo) => helpers.balanceOn({ rows, date: subDays(TODAY, daysAgo) }));
        };
        const before = { ledger: await ledgerOf({ accountId }), chart: await chart() };
        expect(before).toEqual({
          ledger: { currentBalance: 1200, initialBalance: 1200, signedSum: -55, adjustments: [] },
          chart: [0, 0, 1200],
        });
        const preview = await helpers.getUnlinkPreview({ id: accountId, raw: true });
        expect(preview).toMatchObject({
          difference: 55,
          manualTransactionsCount: 2,
          defaultResidualTarget: 'opening-balance',
        });

        await helpers.unlinkAccountFromBankConnection({ id: accountId, raw: true });
        expect({ ledger: await ledgerOf({ accountId }), chart: await chart() }).toEqual({
          ledger: { currentBalance: 1200, initialBalance: 1255, signedSum: -55, adjustments: [] },
          // The past row enters the history from its day: the opening balance the day before, 1255 − 40 on it.
          chart: [1255, 1215, 1200],
        });
      },
    });
  });

  it('moves only the native opening balance when no exchange rate is left, and still unlinks', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const account = await helpers.createSeamAccount({ currencyCode: 'EUR' });
        await createRow({ accountId: account.id, amount: 30, time: addHours(TODAY, 1) });

        // ExchangeRates is a seed table shared across tests on this worker: snapshot and restore it.
        const [eurRates] = (await connection.sequelize.query(
          `SELECT "baseCode", "quoteCode", "date", "rate", "source"
             FROM "ExchangeRates" WHERE "quoteCode" = 'EUR' OR "baseCode" = 'EUR'`,
        )) as [Array<Record<string, unknown>>, unknown];
        try {
          await connection.sequelize.query(
            `DELETE FROM "ExchangeRates" WHERE "quoteCode" = 'EUR' OR "baseCode" = 'EUR'`,
          );

          const response = await helpers.unlinkAccountFromBankConnection({
            id: account.id,
            residualTarget: 'adjustment',
            raw: false,
          });
          expect(response.statusCode).toBe(200);
          expect(await ledgerOf({ accountId: account.id })).toMatchObject({
            currentBalance: 1200,
            initialBalance: 1330,
            adjustments: [],
          });
          await expectIdentity({ accountId: account.id });
        } finally {
          await connection.sequelize.query(
            `DELETE FROM "ExchangeRates" WHERE "quoteCode" = 'EUR' OR "baseCode" = 'EUR'`,
          );
          for (const row of eurRates) {
            await connection.sequelize.query(
              `INSERT INTO "ExchangeRates" ("baseCode", "quoteCode", "date", "rate", "source")
               VALUES (:baseCode, :quoteCode, :date, :rate, :source)`,
              { replacements: row },
            );
          }
        }
      },
    });
  });
});

describe('Stored bank days on unlink', () => {
  const CHART_DAYS = [6, 5, 4, 3, 2, 1, 0];
  const chartOf = async ({ accountId }: { accountId: string }) => {
    const rows = await helpers.getBalanceHistory({ accountId, raw: true });
    return CHART_DAYS.map((daysAgo) => helpers.balanceOn({ rows, date: subDays(TODAY, daysAgo) }));
  };

  /**
   * A Monobank-created UAH account: S = 1000 at the seam (6 days ago), bank rows of 100, 50 and 200
   * store the days 6, 4 and 2 (900, 850, 650), and today holds the bank's 650. A manual 30 expense
   * three days ago sits between two bank days and leaves a difference of +30.
   */
  const connectMonobank = async ({ token }: { token: string }) => {
    global.mswMockServer.use(
      getMonobankTransactionsMock({
        response: [
          helpers.monobank.buildTransaction({ time: noon({ daysAgo: 6 }), amount: -10000, balance: 90000 }),
          helpers.monobank.buildTransaction({ time: noon({ daysAgo: 4 }), amount: -5000, balance: 85000 }),
          helpers.monobank.buildTransaction({ time: noon({ daysAgo: 2 }), amount: -20000, balance: 65000 }),
        ],
        respectDateRange: true,
      }),
    );
    const { connectionId } = await helpers.monobank.pair(token);
    const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
    const external = accounts.find((account) => account.currency === 'UAH')!;
    const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
      connectionId,
      accountExternalIds: [external.externalId],
      raw: true,
    });
    const accountId = syncedAccounts[0]!.id as string;
    await helpers.bankDataProviders.waitForAccountsSyncToSettle();
    return { connectionId, accountId };
  };

  const connectWithManualRow = async ({ token, stripSeam }: { token: string; stripSeam: boolean }) => {
    const { accountId } = await connectMonobank({ token });
    if (stripSeam) await helpers.stripBalanceHistory({ accountId });
    await createRow({ accountId, amount: 30, time: noon({ daysAgo: 3 }) });
    expect(await helpers.readAccount({ accountId })).toMatchObject({ currentBalance: 650, initialBalance: 1000 });
    expect((await helpers.getUnlinkPreview({ id: accountId, raw: true })).difference).toBe(30);
    return accountId;
  };

  const BANK_CHART = [900, 900, 850, 850, 650, 650, 650];
  // Days before the manual row take the whole +30; from its day on the row cancels it.
  const OPENING_CHART = [930, 930, 880, 850, 650, 650, 650];
  // A foreign-currency manual account is rebuilt from its rows: the manual row shows from its day,
  // and the adjustment dated today brings the chart back to the bank's figure.
  const FOREIGN_ADJUSTMENT_CHART = [900, 900, 850, 820, 620, 620, 650];

  it('moves only the days before an uncounted manual row when the opening balance takes the difference', async () => {
    const cases = [
      { stripSeam: false, residualTarget: 'opening-balance', chart: OPENING_CHART, initialBalance: 1030 },
      { stripSeam: false, residualTarget: 'adjustment', chart: BANK_CHART, initialBalance: 1000 },
      { stripSeam: true, residualTarget: undefined, chart: OPENING_CHART, initialBalance: 1030 },
      { stripSeam: true, residualTarget: 'adjustment', chart: BANK_CHART, initialBalance: 1000 },
    ] as const;
    const results: { currentBalance: number; initialBalance: number; chart: number[] }[] = [];
    for (const [index, { stripSeam, residualTarget }] of cases.entries()) {
      results.push(
        await helpers.asBaseCurrencyUser({
          currencyCode: 'UAH',
          fn: async () => {
            const accountId = await connectWithManualRow({ token: `unlink-bank-days-${index}`, stripSeam });
            expect(await chartOf({ accountId })).toEqual(BANK_CHART);

            await helpers.unlinkAccountFromBankConnection({ id: accountId, residualTarget, raw: true });
            await expectIdentity({ accountId });
            const { currentBalance, initialBalance } = await ledgerOf({ accountId });
            return { currentBalance, initialBalance, chart: await chartOf({ accountId }) };
          },
        }),
      );
    }
    expect(results).toEqual(cases.map(({ chart, initialBalance }) => ({ currentBalance: 650, initialBalance, chart })));
  });

  it('keeps the same days on a foreign-currency account before and after the nightly sweep', async () => {
    const seededDays = eachDayOfInterval({ start: subDays(TODAY, 14), end: TODAY });
    // 1 UAH = 2 USD.
    const RATE = 2;
    try {
      for (const date of seededDays) {
        await helpers.seedUsdExchangeRates({ date, ratesPerUsd: { UAH: 0.5 } });
      }
      const targets = ['opening-balance', 'adjustment'] as const;
      const results: { unlinked: number[]; swept: number[] }[] = [];
      for (const [index, residualTarget] of targets.entries()) {
        results.push(
          await helpers.asBaseCurrencyUser({
            currencyCode: 'USD',
            fn: async () => {
              const accountId = await connectWithManualRow({
                token: `unlink-bank-days-usd-${index}`,
                stripSeam: false,
              });
              expect(await chartOf({ accountId })).toEqual(BANK_CHART.map((value) => value * RATE));

              await helpers.unlinkAccountFromBankConnection({ id: accountId, residualTarget, raw: true });
              const unlinked = await chartOf({ accountId });
              await runBalanceRevalueSweep();
              return { unlinked, swept: await chartOf({ accountId }) };
            },
          }),
        );
      }
      expect(results).toEqual(
        targets.map((target) => {
          const chart = (target === 'opening-balance' ? OPENING_CHART : FOREIGN_ADJUSTMENT_CHART).map(
            (value) => value * RATE,
          );
          return { unlinked: chart, swept: chart };
        }),
      );
    } finally {
      await helpers.clearExchangeRatesForDates({ dates: seededDays });
    }
  });

  const storedDays = async ({ accountId }: { accountId: string }) =>
    (await helpers.getBalanceHistory({ accountId, raw: true }))
      .map((row) => ({ date: helpers.dateKey({ date: row.date }), amount: Number(row.amount) }))
      .toSorted((a, b) => a.date.localeCompare(b.date));

  const BANK_DAYS = [
    { daysAgo: 6, amount: 900 },
    { daysAgo: 4, amount: 850 },
    { daysAgo: 2, amount: 650 },
    { daysAgo: 0, amount: 650 },
  ].map(({ daysAgo, amount }) => ({ date: helpers.dateKey({ date: subDays(TODAY, daysAgo) }), amount }));

  /**
   * An account connected before seams existed: its opening balance and its base-currency stamp still
   * hold the balance at connect (650), and no day before the first bank day is stored.
   */
  const connectOldAccount = async ({ token, rate = 1 }: { token: string; rate?: number }) => {
    const connected = await connectMonobank({ token });
    const { accountId } = connected;
    await helpers.stripBalanceHistory({ accountId });
    await connection.sequelize.query(
      `UPDATE "Accounts" SET "initialBalance" = "currentBalance", "refInitialBalance" = "refCurrentBalance"
        WHERE "id" = :accountId`,
      { replacements: { accountId } },
    );
    await connection.sequelize.query(`DELETE FROM "Balances" WHERE "accountId" = :accountId AND "date" < :firstDay`, {
      replacements: { accountId, firstDay: BANK_DAYS[0]!.date },
    });
    expect(await helpers.readAccount({ accountId })).toMatchObject({
      currentBalance: 650,
      initialBalance: 650,
      refInitialBalance: 650 * rate,
    });
    expect(await storedDays({ accountId })).toEqual(BANK_DAYS.map((day) => ({ ...day, amount: day.amount * rate })));
    return connected;
  };

  it('puts the bank part of an older account gap into the opening balance without moving a stored day', async () => {
    const INCOME_OPENING_CHART = [870, 870, 820, 850, 650, 650, 650];
    const cases = [
      { action: 'unlink', residualTarget: undefined, manualRow: null },
      { action: 'unlink', residualTarget: 'adjustment', manualRow: null },
      { action: 'unlink', residualTarget: 'opening-balance', manualRow: TRANSACTION_TYPES.expense },
      { action: 'unlink', residualTarget: 'adjustment', manualRow: TRANSACTION_TYPES.expense },
      { action: 'unlink', residualTarget: undefined, manualRow: TRANSACTION_TYPES.income },
      { action: 'archive', residualTarget: undefined, manualRow: TRANSACTION_TYPES.expense },
      { action: 'disconnect', residualTarget: undefined, manualRow: TRANSACTION_TYPES.expense },
      // Reconnected before link days existed: which manual rows its bank counted is unknown.
      { action: 'reconnected', residualTarget: undefined, manualRow: TRANSACTION_TYPES.expense },
    ] as const;
    const results: unknown[] = [];
    for (const [index, { action, residualTarget, manualRow }] of cases.entries()) {
      results.push(
        await helpers.asBaseCurrencyUser({
          currencyCode: 'UAH',
          fn: async () => {
            const { connectionId, accountId } = await connectOldAccount({ token: `unlink-old-account-${index}` });
            if (manualRow) {
              await createRow({ accountId, amount: 30, time: noon({ daysAgo: 3 }), transactionType: manualRow });
            }
            if (action === 'reconnected') {
              await helpers.patchAccountExternalData({
                accountId,
                patch: { connectionHistory: { lastDisconnectedAt: subDays(TODAY, 30).toISOString() } },
              });
            }
            const { difference, manualTransactionsCount, defaultResidualTarget } = await helpers.getUnlinkPreview({
              id: accountId,
              raw: true,
            });

            if (action === 'unlink' || action === 'reconnected') {
              await helpers.unlinkAccountFromBankConnection({ id: accountId, residualTarget, raw: true });
            } else if (action === 'archive') {
              await helpers.updateAccount({ id: accountId, payload: { status: ACCOUNT_STATUSES.archived } });
            } else {
              await helpers.bankDataProviders.disconnectProvider({ connectionId });
            }
            await expectIdentity({ accountId });
            const { currentBalance, initialBalance, adjustments } = await ledgerOf({ accountId });
            return {
              preview: { difference, manualTransactionsCount, defaultResidualTarget },
              ledger: { currentBalance, initialBalance, adjustments },
              chart: await chartOf({ accountId }),
              ...(manualRow && action !== 'reconnected' ? {} : { days: await storedDays({ accountId }) }),
            };
          },
        }),
      );
    }

    const expected = ({
      action,
      manualRow,
      residualTarget,
    }: {
      action: string;
      manualRow: TRANSACTION_TYPES | null;
      residualTarget: string | undefined;
    }) => {
      if (action === 'reconnected') {
        return {
          preview: { difference: 0, manualTransactionsCount: 0, defaultResidualTarget: 'opening-balance' },
          ledger: { currentBalance: 650, initialBalance: 1030, adjustments: [] },
          chart: BANK_CHART,
          days: BANK_DAYS,
        };
      }
      const preview = {
        difference: manualRow === null ? 0 : manualRow === TRANSACTION_TYPES.expense ? 30 : -30,
        manualTransactionsCount: manualRow === null ? 0 : 1,
        defaultResidualTarget: 'opening-balance',
      };
      if (manualRow === null) {
        return {
          preview,
          ledger: { currentBalance: 650, initialBalance: 1000, adjustments: [] },
          chart: BANK_CHART,
          days: BANK_DAYS,
        };
      }
      if (residualTarget === 'adjustment') {
        return { preview, ledger: { currentBalance: 650, initialBalance: 1000, adjustments: [30] }, chart: BANK_CHART };
      }
      return manualRow === TRANSACTION_TYPES.expense
        ? { preview, ledger: { currentBalance: 650, initialBalance: 1030, adjustments: [] }, chart: OPENING_CHART }
        : {
            preview,
            ledger: { currentBalance: 650, initialBalance: 970, adjustments: [] },
            chart: INCOME_OPENING_CHART,
          };
    };
    expect(results).toEqual(cases.map(expected));
  });

  it('states the bank part of an older foreign-currency account in the base currency', async () => {
    const seededDays = eachDayOfInterval({ start: subDays(TODAY, 14), end: TODAY });
    const RATE = 2;
    try {
      for (const date of seededDays) {
        await helpers.seedUsdExchangeRates({ date, ratesPerUsd: { UAH: 0.5 } });
      }
      const result = await helpers.asBaseCurrencyUser({
        currencyCode: 'USD',
        fn: async () => {
          const { accountId } = await connectOldAccount({ token: 'unlink-old-account-usd', rate: RATE });
          await createRow({ accountId, amount: 30, time: noon({ daysAgo: 3 }) });

          await helpers.unlinkAccountFromBankConnection({ id: accountId, raw: true });
          const { initialBalance, refInitialBalance } = await helpers.readAccount({ accountId });
          const unlinked = await chartOf({ accountId });
          await runBalanceRevalueSweep();
          return { initialBalance, refInitialBalance, unlinked, swept: await chartOf({ accountId }) };
        },
      });
      const chart = OPENING_CHART.map((value) => value * RATE);
      expect(result).toEqual({ initialBalance: 1030, refInitialBalance: 1030 * RATE, unlinked: chart, swept: chart });
    } finally {
      await helpers.clearExchangeRatesForDates({ dates: seededDays });
    }
  });
});
