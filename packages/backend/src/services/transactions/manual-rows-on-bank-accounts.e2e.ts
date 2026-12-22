import {
  ACCOUNT_TYPES,
  type RecordId,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_PERIOD_STATUSES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  asDecimal,
} from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import { runBalanceRevalueSweep } from '@root/crons/balance-revalue-sweep';
import * as helpers from '@tests/helpers';
import { getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import { getWalutomatBalancesMock, getWalutomatHistoryMock } from '@tests/mocks/walutomat/mock-api';
import { addHours, eachDayOfInterval, format, startOfDay, subDays } from 'date-fns';

/**
 * A planned or hand-typed (`system`) row is the user's on any account, at any date. On a bank
 * account the bank keeps `currentBalance` and every day from the seam on; a manual row before the
 * seam reshapes only the derived days before it.
 */

const TODAY = startOfDay(new Date());
const dayStart = ({ daysAgo }: { daysAgo: number }) => subDays(TODAY, daysAgo);
/** Noon `daysAgo` days back; a negative value lies in the future. */
const noon = ({ daysAgo }: { daysAgo: number }) => addHours(dayStart({ daysAgo }), 12);
const SEAM_DAY_ROW_TIME = addHours(TODAY, 1);

type BalanceRows = Awaited<ReturnType<typeof helpers.getBalanceHistory<true>>>;

const balancesOn = ({ rows, days }: { rows: BalanceRows; days: number[] }) =>
  days.map((daysAgo) => helpers.balanceOn({ rows, date: dayStart({ daysAgo }) }));

const readState = async ({ accountId, days }: { accountId: string; days: number[] }) => {
  const [account, rows] = await Promise.all([
    helpers.readAccount({ accountId }),
    helpers.getBalanceHistory({ accountId, raw: true }),
  ]);
  return {
    currentBalance: account.currentBalance,
    initialBalance: account.initialBalance,
    chart: balancesOn({ rows, days }),
  };
};

const firstCategoryId = async () => (await helpers.getCategoriesList())[0]!.id as RecordId;

const currentBalanceOf = async ({ accountId }: { accountId: string }) =>
  (await helpers.readAccount({ accountId })).currentBalance;

const expectStatus = async ({ request, status }: { request: Promise<{ statusCode: number }>; status: number }) =>
  expect((await request).statusCode).toBe(status);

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
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: accountId as RecordId,
      categoryId: await firstCategoryId(),
      amount,
      transactionType,
      time: time.toISOString(),
    }),
    raw: true,
  });
  return tx!;
};

const createTransfer = async ({
  fromAccountId,
  toAccountId,
  amount,
  destinationAmount = amount,
  time,
}: {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  destinationAmount?: number;
  time: Date;
}) => {
  const [fromLeg, toLeg] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: fromAccountId as RecordId,
      categoryId: await firstCategoryId(),
      amount,
      destinationAmount,
      destinationAccountId: toAccountId as RecordId,
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      transactionType: TRANSACTION_TYPES.expense,
      time: time.toISOString(),
    }),
    raw: true,
  });
  return { fromLeg: fromLeg!, toLeg: toLeg! };
};

const createManualAccount = async ({ currencyCode = 'USD' }: { currencyCode?: string } = {}) =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({ currencyCode, initialBalance: 1000 }),
    raw: true,
  });

/** A bank-typed account without a connection and without a seam, the state of accounts connected before seams existed. */
const createBankAccountWithoutSeam = async ({ currencyCode = 'USD' }: { currencyCode?: string } = {}) =>
  helpers.createAccount({
    payload: { ...helpers.buildAccountPayload({ currencyCode, initialBalance: 1000 }), type: ACCOUNT_TYPES.monobank },
    raw: true,
  });

const connectMonobank = async ({ token }: { token: string }) => {
  // Own token per test: the token hash keys the queue lane, which other files' leftover jobs share.
  const { connectionId } = await helpers.monobank.pair(token);
  const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
  const external = accounts.find((account) => account.currency === 'UAH')!;
  const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: [external.externalId],
    raw: true,
  });
  return { connectionId, accountId: syncedAccounts[0]!.id as string };
};

const syncMonobank = async ({ connectionId, accountId }: { connectionId: string; accountId: string }) => {
  const { jobGroupId } = await helpers.bankDataProviders.syncTransactionsForAccount({
    connectionId,
    accountId,
    raw: true,
  });
  await helpers.bankDataProviders.waitForSyncJobsToComplete({ connectionId, jobGroupId: jobGroupId! });
};

/**
 * Walks one manual row through create, edit, a move across the seam and back, delete, restore and
 * bulk delete at each of `fromSeam`: from the seam on nothing moves. `beforeSeam` is a day before
 * the seam, whose derived history must follow the row; `seamBalance` is S.
 */
const expectManualRowLifecycle = async ({
  accountId,
  days,
  fromSeam,
  beforeSeam,
}: {
  accountId: string;
  days: number[];
  fromSeam: Date[];
  beforeSeam?: { daysAgo: number; seamBalance: number };
}) => {
  const [, otherCategory] = await helpers.getCategoriesList();
  const read = () => readState({ accountId, days });
  const start = await read();
  const preSeamChart = async () =>
    balancesOn({
      rows: await helpers.getBalanceHistory({ accountId, raw: true }),
      days: [beforeSeam!.daysAgo + 1, beforeSeam!.daysAgo],
    });

  for (const time of fromSeam) {
    const row = await createRow({ accountId, amount: 30, time });
    expect(row.accountType).toBe(ACCOUNT_TYPES.system);
    expect(await read()).toEqual(start);

    await expectStatus({
      request: helpers.updateTransaction({ id: row.id, payload: { amount: 50, categoryId: otherCategory!.id } }),
      status: 200,
    });
    expect(await read()).toEqual(start);

    if (beforeSeam) {
      await expectStatus({
        request: helpers.updateTransaction({
          id: row.id,
          payload: { time: noon({ daysAgo: beforeSeam.daysAgo }).toISOString() },
        }),
        status: 200,
      });
      expect(await read()).toEqual({ ...start, initialBalance: start.initialBalance + 50 });
      expect(await preSeamChart()).toEqual([beforeSeam.seamBalance + 50, beforeSeam.seamBalance]);

      await expectStatus({
        request: helpers.updateTransaction({ id: row.id, payload: { time: time.toISOString() } }),
        status: 200,
      });
      expect(await read()).toEqual(start);
    }

    await expectStatus({ request: helpers.deleteTransaction({ id: row.id }), status: 200 });
    expect(await read()).toEqual(start);
    await expectStatus({ request: helpers.restoreTrash({ transactionIds: [row.id] }), status: 200 });
    expect(await read()).toEqual(start);
    await expectStatus({
      request: helpers.bulkDeleteTransactions({ payload: { transactionIds: [row.id] } }),
      status: 200,
    });
    expect(await read()).toEqual(start);
  }

  if (beforeSeam) {
    const row = await createRow({ accountId, amount: 30, time: noon({ daysAgo: beforeSeam.daysAgo }) });
    expect(await read()).toEqual({ ...start, initialBalance: start.initialBalance + 30 });
    expect(await preSeamChart()).toEqual([beforeSeam.seamBalance + 30, beforeSeam.seamBalance]);
    await expectStatus({ request: helpers.deleteTransaction({ id: row.id }), status: 200 });
    expect(await read()).toEqual(start);
  }
};

describe('Manual rows on bank accounts', () => {
  it('lives a full life at any date on a Monobank-created account, while its bank rows keep every lock', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'UAH',
      fn: async () => {
        global.mswMockServer.use(
          getMonobankTransactionsMock({
            response: [
              helpers.monobank.buildTransaction({ time: noon({ daysAgo: 5 }), amount: -10000, balance: 90000 }),
              helpers.monobank.buildTransaction({ time: noon({ daysAgo: 3 }), amount: -20000, balance: 70000 }),
            ],
            respectDateRange: true,
          }),
        );
        const { accountId } = await connectMonobank({ token: 'manual-rows-lifecycle-monobank' });
        expect(await helpers.readAccount({ accountId })).toMatchObject({
          bankSeamAt: dayStart({ daysAgo: 5 }).toISOString(),
          currentBalance: 700,
          initialBalance: 1000,
        });
        const days = [5, 4, 3, 2, 1, 0, -1, -2];
        const start = await readState({ accountId, days });

        await expectManualRowLifecycle({
          accountId,
          days,
          fromSeam: [noon({ daysAgo: 5 }), noon({ daysAgo: 2 }), noon({ daysAgo: -2 })],
          beforeSeam: { daysAgo: 8, seamBalance: 1000 },
        });

        const bankRows = (await helpers.getTransactions({ accountIds: [accountId], raw: true })).filter(
          (tx) => tx.accountType === ACCOUNT_TYPES.monobank,
        );
        expect(bankRows).toHaveLength(2);
        const bankRow = bankRows[0]!;
        const otherAccount = await createManualAccount({ currencyCode: 'UAH' });
        for (const payload of [
          { amount: 5 },
          { time: noon({ daysAgo: 4 }).toISOString() },
          { transactionType: TRANSACTION_TYPES.income },
          { accountId: otherAccount.id },
        ]) {
          await expectStatus({
            request: helpers.updateTransaction({ id: bankRow.id, payload }),
            status: ERROR_CODES.ValidationError,
          });
        }
        const [, otherCategory] = await helpers.getCategoriesList();
        await expectStatus({
          request: helpers.updateTransaction({ id: bankRow.id, payload: { categoryId: otherCategory!.id } }),
          status: 200,
        });
        await expectStatus({
          request: helpers.deleteTransaction({ id: bankRow.id }),
          status: ERROR_CODES.ValidationError,
        });

        const manualRow = await createRow({ accountId, amount: 10, time: noon({ daysAgo: 1 }) });
        const bankOnly = await helpers.bulkDeleteTransactions({ payload: { transactionIds: [bankRow.id] } });
        const mixed = await helpers.bulkDeleteTransactions({
          payload: { transactionIds: [bankRow.id, manualRow.id] },
        });
        for (const response of [bankOnly, mixed]) {
          expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
          expect(JSON.stringify(response.body)).toContain(bankRow.id);
        }
        expect(
          (await helpers.getTransactions({ accountIds: [accountId], raw: true })).map((tx) => tx.id).toSorted(),
        ).toEqual([...bankRows.map((tx) => tx.id), manualRow.id].toSorted());
        expect(await readState({ accountId, days })).toEqual(start);
      },
    });
  });

  it('lives a full life on a linked account and on a bank account without a seam, moving no balance', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const linked = await helpers.createSeamAccount();
        expect(await helpers.readAccount({ accountId: linked.id })).toMatchObject({
          bankSeamAt: TODAY.toISOString(),
          currentBalance: 1200,
        });
        await expectManualRowLifecycle({
          accountId: linked.id,
          days: [0, -1, -2],
          fromSeam: [SEAM_DAY_ROW_TIME, noon({ daysAgo: -2 })],
          beforeSeam: { daysAgo: 3, seamBalance: 1200 },
        });
      },
    });

    await helpers.asBaseCurrencyUser({
      currencyCode: 'EUR',
      fn: async () => {
        const { connectionId } = await helpers.walutomat.pair();
        global.mswMockServer.use(getWalutomatBalancesMock(), getWalutomatHistoryMock({ response: [] }));
        const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
          connectionId,
          accountExternalIds: ['wallet-eur'],
          raw: true,
        });
        const accountId = syncedAccounts[0]!.id;
        // No HTTP call can take the seam away again; accounts connected before seams existed have none.
        await helpers.stripBalanceHistory({ accountId });
        expect(await helpers.readAccount({ accountId })).toMatchObject({ bankSeamAt: null, currentBalance: 1450.5 });

        await expectManualRowLifecycle({
          accountId,
          days: [4, 3, 2, 1, 0, -1, -2],
          fromSeam: [noon({ daysAgo: 3 }), SEAM_DAY_ROW_TIME, noon({ daysAgo: -2 })],
        });
      },
    });
  });

  it('moves a manual row between manual and bank accounts, each side judged on its own', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const manual = await createManualAccount();
        const otherManual = await createManualAccount();
        const linked = await helpers.createSeamAccount();
        const noSeam = await createBankAccountWithoutSeam();
        const linkedStart = await readState({ accountId: linked.id, days: [0, -1] });
        const noSeamStart = await readState({ accountId: noSeam.id, days: [0, -1] });
        const balances = async () => ({
          manual: await currentBalanceOf({ accountId: manual.id }),
          otherManual: await currentBalanceOf({ accountId: otherManual.id }),
          linked: await readState({ accountId: linked.id, days: [0, -1] }),
          noSeam: await readState({ accountId: noSeam.id, days: [0, -1] }),
        });
        const moveTo = async ({ id, accountId, time }: { id: RecordId; accountId: string; time?: Date }) => {
          const response = await helpers.updateTransaction({
            id,
            payload: { accountId: accountId as RecordId, ...(time && { time: time.toISOString() }) },
          });
          expect(response.statusCode).toBe(200);
          expect(await helpers.getTransactionById({ id, raw: true })).toMatchObject({
            accountId,
            accountType: ACCOUNT_TYPES.system,
          });
        };

        const row = await createRow({ accountId: manual.id, amount: 30, time: SEAM_DAY_ROW_TIME });
        expect(await balances()).toEqual({ manual: 970, otherManual: 1000, linked: linkedStart, noSeam: noSeamStart });

        await moveTo({ id: row.id, accountId: otherManual.id });
        expect(await balances()).toEqual({ manual: 1000, otherManual: 970, linked: linkedStart, noSeam: noSeamStart });

        await moveTo({ id: row.id, accountId: linked.id });
        expect(await balances()).toEqual({ manual: 1000, otherManual: 1000, linked: linkedStart, noSeam: noSeamStart });

        await moveTo({ id: row.id, accountId: noSeam.id });
        expect(await balances()).toEqual({ manual: 1000, otherManual: 1000, linked: linkedStart, noSeam: noSeamStart });

        await moveTo({ id: row.id, accountId: manual.id });
        expect(await balances()).toEqual({ manual: 970, otherManual: 1000, linked: linkedStart, noSeam: noSeamStart });

        // Before the seam the linked account's derived history takes the row: S = 1200 stays, the opening balance follows.
        await moveTo({ id: row.id, accountId: linked.id, time: noon({ daysAgo: 3 }) });
        const linkedWithRow = { ...linkedStart, initialBalance: linkedStart.initialBalance + 30 };
        expect(await balances()).toEqual({
          manual: 1000,
          otherManual: 1000,
          linked: linkedWithRow,
          noSeam: noSeamStart,
        });

        await moveTo({ id: row.id, accountId: noSeam.id });
        expect(await balances()).toEqual({ manual: 1000, otherManual: 1000, linked: linkedStart, noSeam: noSeamStart });

        await moveTo({ id: row.id, accountId: linked.id });
        expect(await balances()).toEqual({
          manual: 1000,
          otherManual: 1000,
          linked: linkedWithRow,
          noSeam: noSeamStart,
        });

        await moveTo({ id: row.id, accountId: otherManual.id });
        expect(await balances()).toEqual({ manual: 1000, otherManual: 970, linked: linkedStart, noSeam: noSeamStart });
      },
    });
  });

  it('moves only the manual side of a transfer between a manual and a bank account, also in two currencies', async () => {
    const seededDays = eachDayOfInterval({ start: dayStart({ daysAgo: 14 }), end: TODAY });
    try {
      for (const date of seededDays) {
        await helpers.seedUsdExchangeRates({ date, ratesPerUsd: { EUR: 0.5 } });
      }
      await helpers.asBaseCurrencyUser({
        currencyCode: 'USD',
        fn: async () => {
          const manual = await createManualAccount();
          const linked = await helpers.createSeamAccount();
          await helpers.addUserCurrencyByCode({ code: 'EUR', raw: true });
          const eurBank = await createBankAccountWithoutSeam({ currencyCode: 'EUR' });
          const linkedStart = await readState({ accountId: linked.id, days: [0, -1] });
          const eurBankStart = await currentBalanceOf({ accountId: eurBank.id });
          const balances = async () => ({
            manual: await currentBalanceOf({ accountId: manual.id }),
            linked: await readState({ accountId: linked.id, days: [0, -1] }),
            eurBank: await currentBalanceOf({ accountId: eurBank.id }),
          });
          const unchangedBank = { linked: linkedStart, eurBank: eurBankStart };
          const edit = async ({ id, payload }: { id: RecordId; payload: Record<string, unknown> }) =>
            expectStatus({ request: helpers.updateTransaction({ id, payload }), status: 200 });

          // Manual to bank: create, amount, date across the seam, delete.
          const toBank = await createTransfer({
            fromAccountId: manual.id,
            toAccountId: linked.id,
            amount: 50,
            time: SEAM_DAY_ROW_TIME,
          });
          expect(toBank.toLeg.accountType).toBe(ACCOUNT_TYPES.system);
          expect(await balances()).toEqual({ manual: 950, ...unchangedBank });
          await edit({ id: toBank.fromLeg.id, payload: { amount: 70 } });
          expect(await balances()).toEqual({ manual: 930, ...unchangedBank });
          await edit({ id: toBank.fromLeg.id, payload: { time: noon({ daysAgo: 3 }).toISOString() } });
          expect(await balances()).toEqual({
            manual: 930,
            ...unchangedBank,
            linked: { ...linkedStart, initialBalance: linkedStart.initialBalance - 70 },
          });
          await edit({ id: toBank.toLeg.id, payload: { time: SEAM_DAY_ROW_TIME.toISOString() } });
          expect(await balances()).toEqual({ manual: 930, ...unchangedBank });
          await expectStatus({ request: helpers.deleteTransaction({ id: toBank.fromLeg.id }), status: 200 });
          expect(await balances()).toEqual({ manual: 1000, ...unchangedBank });

          // Bank to manual, edited and deleted through the bank-side leg.
          const fromBank = await createTransfer({
            fromAccountId: linked.id,
            toAccountId: manual.id,
            amount: 40,
            time: SEAM_DAY_ROW_TIME,
          });
          expect(fromBank.fromLeg.accountType).toBe(ACCOUNT_TYPES.system);
          expect(await balances()).toEqual({ manual: 1040, ...unchangedBank });
          await edit({ id: fromBank.fromLeg.id, payload: { amount: 60 } });
          expect(await balances()).toEqual({ manual: 1060, ...unchangedBank });
          await expectStatus({ request: helpers.deleteTransaction({ id: fromBank.fromLeg.id }), status: 200 });
          expect(await balances()).toEqual({ manual: 1000, ...unchangedBank });

          // An ordinary expense turned into a transfer to the bank account.
          const expense = await createRow({ accountId: manual.id, amount: 25, time: SEAM_DAY_ROW_TIME });
          expect(await balances()).toEqual({ manual: 975, ...unchangedBank });
          const converted = await helpers.updateTransaction({
            id: expense.id,
            payload: {
              transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
              destinationAccountId: linked.id,
              destinationAmount: 25,
            },
          });
          expect(converted.statusCode).toBe(200);
          const convertedLegs = await helpers.getTransactions({ accountIds: [linked.id], raw: true });
          expect(
            convertedLegs.filter((tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.common_transfer),
          ).toEqual([expect.objectContaining({ amount: 25, accountType: ACCOUNT_TYPES.system })]);
          expect(await balances()).toEqual({ manual: 975, ...unchangedBank });
          await expectStatus({ request: helpers.deleteTransaction({ id: expense.id }), status: 200 });
          expect(await balances()).toEqual({ manual: 1000, ...unchangedBank });

          // Two currencies: 50 USD out of the manual account, 25 EUR into the bank one.
          const crossCurrency = await createTransfer({
            fromAccountId: manual.id,
            toAccountId: eurBank.id,
            amount: 50,
            destinationAmount: 25,
            time: SEAM_DAY_ROW_TIME,
          });
          expect(crossCurrency.toLeg).toMatchObject({ currencyCode: 'EUR', accountType: ACCOUNT_TYPES.system });
          expect(await balances()).toEqual({ manual: 950, ...unchangedBank });
          await edit({ id: crossCurrency.fromLeg.id, payload: { amount: 60, destinationAmount: 30 } });
          expect(await balances()).toEqual({ manual: 940, ...unchangedBank });
          await expectStatus({ request: helpers.deleteTransaction({ id: crossCurrency.toLeg.id }), status: 200 });
          expect(await balances()).toEqual({ manual: 1000, ...unchangedBank });
        },
      });
    } finally {
      await helpers.clearExchangeRatesForDates({ dates: seededDays });
    }
  });

  it('keeps a plan confirmed by hand as the user’s row through a later sync, which still fetches the bank rows around it', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'UAH',
      fn: async () => {
        const first = helpers.monobank.buildTransaction({ time: noon({ daysAgo: 6 }), amount: -10000, balance: 90000 });
        global.mswMockServer.use(getMonobankTransactionsMock({ response: [first], respectDateRange: true }));
        const { connectionId, accountId } = await connectMonobank({ token: 'manual-rows-planned-confirm' });
        expect(await currentBalanceOf({ accountId })).toBe(900);

        const [plan] = await helpers.createPlannedTransaction({
          payload: {
            accountId: accountId as RecordId,
            categoryId: await firstCategoryId(),
            amount: 30,
            time: noon({ daysAgo: 2 }).toISOString(),
          },
          raw: true,
        });
        expect(plan).toMatchObject({ isPlanned: true, accountType: ACCOUNT_TYPES.monobank });

        const confirmed = await helpers.updateTransaction({ id: plan!.id, payload: { isPlanned: false } });
        expect(confirmed.statusCode).toBe(200);
        expect(await helpers.getTransactionById({ id: plan!.id, raw: true })).toMatchObject({
          isPlanned: false,
          accountType: ACCOUNT_TYPES.system,
        });
        expect(await currentBalanceOf({ accountId })).toBe(900);

        // One bank row on each side of the confirmed row's date; neither matches its amount.
        const before = helpers.monobank.buildTransaction({ time: noon({ daysAgo: 3 }), amount: -5000, balance: 85000 });
        const after = helpers.monobank.buildTransaction({ time: noon({ daysAgo: 1 }), amount: -7000, balance: 78000 });
        global.mswMockServer.use(
          getMonobankTransactionsMock({ response: [first, before, after], respectDateRange: true }),
        );
        await syncMonobank({ connectionId, accountId });

        const rows = await helpers.getTransactions({ accountIds: [accountId], raw: true });
        expect(rows.filter((tx) => tx.accountType === ACCOUNT_TYPES.monobank).map((tx) => tx.originalId)).toEqual(
          expect.arrayContaining([first.id, before.id, after.id]),
        );
        expect(rows.find((tx) => tx.id === plan!.id)).toMatchObject({
          accountType: ACCOUNT_TYPES.system,
          isPlanned: false,
        });
        expect(await currentBalanceOf({ accountId })).toBe(780);

        await expectStatus({
          request: helpers.updateTransaction({ id: plan!.id, payload: { amount: 45 } }),
          status: 200,
        });
        expect(await currentBalanceOf({ accountId })).toBe(780);
      },
    });
  });

  it('still refuses adjustments, auto-record, payment legs and turning a real row into a plan on a bank account', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const linked = await helpers.createSeamAccount();
        const manual = await createManualAccount();
        const linkedStart = await readState({ accountId: linked.id, days: [0, -1] });

        await expectStatus({
          request: helpers.balanceAdjustment({ id: linked.id, payload: { targetBalance: asDecimal(900) } }),
          status: ERROR_CODES.ValidationError,
        });

        const manualRow = await createRow({ accountId: linked.id, amount: 30, time: SEAM_DAY_ROW_TIME });
        await expectStatus({
          request: helpers.updateTransaction({ id: manualRow.id, payload: { isPlanned: true } }),
          status: ERROR_CODES.ValidationError,
        });

        await expectStatus({
          request: helpers.createTransaction({
            payload: helpers.buildTransactionPayload({
              accountId: manual.id,
              categoryId: await firstCategoryId(),
              amount: 70,
              paymentLegs: [{ accountId: linked.id, amount: 30 }],
            }),
            raw: false,
          }),
          status: ERROR_CODES.ValidationError,
        });

        const dueDate = format(TODAY, 'yyyy-MM-dd');
        const subscription = {
          frequency: SUBSCRIPTION_FREQUENCIES.monthly,
          startDate: dueDate,
          dueDate,
          expectedAmount: 5,
          expectedCurrencyCode: 'USD',
        };
        await expectStatus({
          request: helpers.createSubscription({
            ...subscription,
            name: 'Auto on bank',
            accountId: linked.id,
            autoRecord: true,
          }),
          status: ERROR_CODES.ValidationError,
        });
        // Paying an auto-record subscription from a bank account would move it there for good.
        const autoRecorded = await helpers.createSubscription({
          ...subscription,
          name: 'Auto on manual',
          accountId: manual.id,
          autoRecord: true,
          raw: true,
        });
        const period = await helpers.getOpenSubscriptionPeriod({ id: autoRecorded.id });
        await expectStatus({
          request: helpers.markSubscriptionPeriodPaid({
            id: autoRecorded.id,
            periodId: period.id,
            createTransaction: true,
            accountId: linked.id,
            raw: false,
          }),
          status: ERROR_CODES.ValidationError,
        });
        expect(await helpers.getSubscriptionById({ id: autoRecorded.id, raw: true })).toMatchObject({
          accountId: manual.id,
        });

        expect(await readState({ accountId: linked.id, days: [0, -1] })).toEqual(linkedStart);
        expect(await currentBalanceOf({ accountId: manual.id })).toBe(1000);
      },
    });
  });

  it('books a recurring payment on a bank account as the user’s row and takes it back on revert', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const linked = await helpers.createSeamAccount();
        const linkedStart = await readState({ accountId: linked.id, days: [0, -1] });
        const dueDate = format(TODAY, 'yyyy-MM-dd');
        const subscription = await helpers.createSubscription({
          name: 'Paid from the bank',
          frequency: SUBSCRIPTION_FREQUENCIES.monthly,
          startDate: dueDate,
          dueDate,
          accountId: linked.id,
          expectedAmount: 15,
          expectedCurrencyCode: 'USD',
          raw: true,
        });
        const period = await helpers.getOpenSubscriptionPeriod({ id: subscription.id });

        const paid = await helpers.markSubscriptionPeriodPaid({
          id: subscription.id,
          periodId: period.id,
          createTransaction: true,
          time: SEAM_DAY_ROW_TIME.toISOString(),
          raw: true,
        });
        expect(paid.status).toBe(SUBSCRIPTION_PERIOD_STATUSES.paid);
        const booked = await helpers.getTransactionById({ id: paid.transactionId!, raw: true });
        expect(booked).toMatchObject({ accountId: linked.id, accountType: ACCOUNT_TYPES.system, amount: 15 });
        expect(await readState({ accountId: linked.id, days: [0, -1] })).toEqual(linkedStart);

        await expectStatus({
          request: helpers.revertSubscriptionPeriod({ id: subscription.id, periodId: period.id }),
          status: 200,
        });
        expect(await helpers.getTransactionById({ id: paid.transactionId!, raw: true })).toBeFalsy();
        expect(await readState({ accountId: linked.id, days: [0, -1] })).toEqual(linkedStart);
      },
    });
  });
});

describe('Unlinking an account holding manual rows from its seam on', () => {
  const signedSumOf = async ({ accountId }: { accountId: string }) =>
    (await helpers.getTransactions({ accountIds: [accountId], raw: true })).reduce(
      (sum, tx) => sum + (tx.transactionType === TRANSACTION_TYPES.income ? 1 : -1) * Number(tx.amount),
      0,
    );
  const CHART_DAYS = [12, 11, 10, 9, 5, 1, 0, -1, -2];
  const chartOf = async ({ accountId }: { accountId: string }) =>
    balancesOn({ rows: await helpers.getBalanceHistory({ accountId, raw: true }), days: CHART_DAYS });
  const adjustmentsOf = async ({ accountId }: { accountId: string }) =>
    (await helpers.getTransactions({ accountIds: [accountId], raw: true }))
      .filter((tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet)
      .map((tx) => ({ signedAmount: (tx.transactionType === TRANSACTION_TYPES.income ? 1 : -1) * Number(tx.amount) }));

  /**
   * A seam account (S = 1200 today, opening balance 1300) holding a manual 30 expense on the seam day:
   * the unlink corrects +30 with either target and the card stays on the bank's 1200.
   * `rate` is the account currency's price in the base currency.
   */
  const expectUnlinkKeepsBalance = async ({ currencyCode, rate }: { currencyCode: string; rate: number }) => {
    for (const residualTarget of ['adjustment', 'opening-balance'] as const) {
      const account = await helpers.createSeamAccount({ currencyCode });
      const row = await createRow({ accountId: account.id, amount: 30, time: SEAM_DAY_ROW_TIME });
      const linked = await helpers.readAccount({ accountId: account.id });
      const linkedChart = await chartOf({ accountId: account.id });
      expect(linked.currentBalance).toBe(1200);
      expect(linkedChart).toEqual([0, 1300, 1200, 1200, 1200, 1200, 1200, 1200, 1200].map((value) => value * rate));
      expect((await helpers.getUnlinkPreview({ id: account.id, raw: true })).difference).toBe(30);

      // The opening balance moves every day before today; today's row stays on the bank's figure.
      const expected =
        residualTarget === 'adjustment'
          ? { initialBalance: 1300, adjustments: [{ signedAmount: 30 }], chart: linkedChart }
          : {
              initialBalance: 1330,
              adjustments: [],
              chart: [0, 1330, 1230, 1230, 1230, 1230, 1200, 1200, 1200].map((value) => value * rate),
            };
      const expectKept = async () => {
        const unlinked = await helpers.readAccount({ accountId: account.id });
        expect({
          currentBalance: unlinked.currentBalance,
          refCurrentBalance: unlinked.refCurrentBalance,
          initialBalance: unlinked.initialBalance,
          adjustments: await adjustmentsOf({ accountId: account.id }),
          chart: await chartOf({ accountId: account.id }),
        }).toEqual({ currentBalance: 1200, refCurrentBalance: 1200 * rate, ...expected });
        expect(unlinked.currentBalance).toBe(unlinked.initialBalance + (await signedSumOf({ accountId: account.id })));
      };

      const response = await helpers.unlinkAccountFromBankConnection({ id: account.id, residualTarget, raw: false });
      expect(response.statusCode).toBe(200);
      await expectKept();
      await runBalanceRevalueSweep();
      await expectKept();

      await expectStatus({ request: helpers.deleteTransaction({ id: row.id }), status: 200 });
      expect(await currentBalanceOf({ accountId: account.id })).toBe(1230);
    }

    // A future-dated manual row: the card keeps the bank's figure, the chart reaches it on that day.
    const future = await helpers.createSeamAccount({ currencyCode });
    await createRow({ accountId: future.id, amount: 20, time: noon({ daysAgo: -1 }) });
    await helpers.unlinkAccountFromBankConnection({ id: future.id, raw: true });
    await runBalanceRevalueSweep();
    const unlinked = await helpers.readAccount({ accountId: future.id });
    expect({
      currentBalance: unlinked.currentBalance,
      initialBalance: unlinked.initialBalance,
      adjustments: await adjustmentsOf({ accountId: future.id }),
    }).toEqual({ currentBalance: 1200, initialBalance: 1300, adjustments: [{ signedAmount: 20 }] });
    return balancesOn({ rows: await helpers.getBalanceHistory({ accountId: future.id, raw: true }), days: [0, -1] });
  };

  it('keeps the current balance, the ledger identity and the chart of a base-currency account, also after the nightly sweep', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        // Nothing rebuilds a base-currency account, so today's row stays pinned to the card.
        expect(await expectUnlinkKeepsBalance({ currencyCode: 'USD', rate: 1 })).toEqual([1200, 1200]);
      },
    });
  });

  it('keeps the current balance, the ledger identity and the chart of a foreign-currency account, also after the nightly sweep', async () => {
    const seededDays = eachDayOfInterval({ start: dayStart({ daysAgo: 14 }), end: TODAY });
    try {
      for (const date of seededDays) {
        await helpers.seedUsdExchangeRates({ date, ratesPerUsd: { EUR: 0.5 } });
      }
      await helpers.asBaseCurrencyUser({
        currencyCode: 'USD',
        fn: async () => {
          // The rebuild counts rows up to each day: 1220 EUR today, the bank's 1200 from the row's day on.
          expect(await expectUnlinkKeepsBalance({ currencyCode: 'EUR', rate: 2 })).toEqual([2440, 2400]);
        },
      });
    } finally {
      await helpers.clearExchangeRatesForDates({ dates: seededDays });
    }
  });
});
