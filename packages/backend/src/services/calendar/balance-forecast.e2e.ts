import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  BANK_PROVIDER_TYPE,
  type RecordId,
  SUBSCRIPTION_FREQUENCIES,
  TRANSACTION_TYPES,
  asDecimal,
} from '@bt/shared/types';
import { toUtcDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import { connection } from '@models/index';
import { redisClient } from '@root/redis-client';
import * as helpers from '@tests/helpers';
import {
  LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
  VALID_LUNCHFLOW_API_KEY,
  getLunchFlowBalanceMock,
  getLunchFlowTransactionsMock,
} from '@tests/mocks/lunchflow/mock-api';
import { startOfDay } from 'date-fns';

const day = ({ days }: { days: number }) => toUtcDateString(new Date(Date.now() + days * 86_400_000));
const noonOf = ({ days }: { days: number }) => `${day({ days })}T12:00:00.000Z`;
const startOfToday = () => `${day({ days: 0 })}T00:00:00.000Z`;

const post = ({
  accountId,
  amount,
  transactionType = TRANSACTION_TYPES.expense,
  time,
}: {
  accountId: RecordId;
  amount: number;
  transactionType?: TRANSACTION_TYPES;
  time: string;
}) =>
  helpers.createTransaction({
    payload: helpers.buildTransactionPayload({ accountId, amount, transactionType, time }),
    raw: true,
  });

const plan = async ({
  accountId,
  amount,
  time,
  note,
  transactionType = TRANSACTION_TYPES.expense,
}: {
  accountId: RecordId;
  amount: number;
  time: string;
  note?: string;
  transactionType?: TRANSACTION_TYPES;
}) => {
  const [planned] = await helpers.createPlannedTransaction({
    payload: { accountId, amount, transactionType, time, note },
    raw: true,
  });
  return planned;
};

const monthly = ({
  name,
  accountId,
  amount,
  days,
}: {
  name: string;
  accountId: RecordId;
  amount: number;
  days: number;
}) =>
  helpers.createSubscription({
    name,
    accountId,
    expectedAmount: amount,
    expectedCurrencyCode: global.BASE_CURRENCY_CODE,
    frequency: SUBSCRIPTION_FREQUENCIES.monthly,
    startDate: day({ days }),
    dueDate: day({ days }),
    raw: true,
  });

const series = ({ from, balances }: { from: number; balances: number[] }) =>
  balances.map((balance, index) => ({ date: day({ days: from + index }), balance }));

describe('Calendar balance forecast', () => {
  it('walks posted rows back, adds pending plans and payments forward, and sums several accounts in the base currency', async () => {
    const range = { from: day({ days: -3 }), to: day({ days: 5 }) };

    expect(await helpers.getBalanceForecast({ ...range, raw: true })).toEqual({
      currencyCode: global.BASE_CURRENCY_CODE,
      days: [],
      excludedAccountIds: [],
    });

    const account = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 1000 }),
      raw: true,
    });
    await post({ accountId: account.id, amount: 100, time: noonOf({ days: -2 }) });
    await post({
      accountId: account.id,
      amount: 40,
      transactionType: TRANSACTION_TYPES.income,
      time: noonOf({ days: -1 }),
    });
    await post({ accountId: account.id, amount: 15, time: startOfToday() });

    // Expired: its match window closed a day ago.
    await plan({ accountId: account.id, amount: 500, time: noonOf({ days: -8 }) });
    // Overdue but still in its window: counted tomorrow.
    await plan({ accountId: account.id, amount: 60, time: noonOf({ days: -2 }) });
    await plan({ accountId: account.id, amount: 200, time: noonOf({ days: 2 }) });
    await monthly({ name: 'Rent', accountId: account.id, amount: 30, days: 3 });
    const gym = await monthly({ name: 'Gym', accountId: account.id, amount: 20, days: 4 });
    const gymPlan = await plan({ accountId: account.id, amount: 20, time: noonOf({ days: 4 }) });
    await helpers.linkTransactionsToSubscription({ id: gym.id, transactionIds: [gymPlan.id], raw: true });
    // An expired plan is not counted, yet it still covers the overdue payment it is linked to.
    const phone = await monthly({ name: 'Phone', accountId: account.id, amount: 45, days: -8 });
    const phonePlan = await plan({ accountId: account.id, amount: 45, time: noonOf({ days: -9 }) });
    await helpers.linkTransactionsToSubscription({ id: phone.id, transactionIds: [phonePlan.id], raw: true });
    await plan({
      accountId: account.id,
      amount: 100,
      time: noonOf({ days: 3 }),
      transactionType: TRANSACTION_TYPES.income,
    });

    const oneAccount = series({ from: -3, balances: [1000, 900, 940, 925, 865, 665, 735, 715, 715] });
    expect(await helpers.getBalanceForecast({ ...range, accountIds: [account.id], raw: true })).toEqual({
      currencyCode: global.BASE_CURRENCY_CODE,
      days: oneAccount,
      excludedAccountIds: [],
    });
    expect(
      await helpers.getBalanceForecast({
        from: day({ days: 3 }),
        to: day({ days: 4 }),
        accountIds: [account.id],
        raw: true,
      }),
    ).toEqual({ currencyCode: global.BASE_CURRENCY_CODE, days: oneAccount.slice(6, 8), excludedAccountIds: [] });

    await helpers.seedUsdExchangeRates({ date: startOfDay(new Date()), ratesPerUsd: { AED: helpers.AED_PER_USD } });
    const usdAccount = await helpers.createAccountIn({ currencyCode: 'USD', initialBalance: 100 });
    await post({ accountId: usdAccount.id, amount: 10, time: startOfToday() });
    // A base-currency payment on the USD account: 8 base units are 2 USD at today's rate.
    await monthly({ name: 'Fee', accountId: usdAccount.id, amount: 8, days: 2 });

    expect(await helpers.getBalanceForecast({ ...range, accountIds: [usdAccount.id], raw: true })).toEqual({
      currencyCode: 'USD',
      days: series({ from: -3, balances: [100, 100, 100, 90, 90, 88, 88, 88, 88] }),
      excludedAccountIds: [],
    });

    const combined = {
      currencyCode: global.BASE_CURRENCY_CODE,
      days: series({ from: -3, balances: [1400, 1300, 1340, 1285, 1225, 1017, 1087, 1067, 1067] }),
      excludedAccountIds: [],
    };
    expect(await helpers.getBalanceForecast({ ...range, accountIds: [account.id, usdAccount.id], raw: true })).toEqual(
      combined,
    );
    expect(await helpers.getBalanceForecast({ ...range, raw: true })).toEqual(combined);

    const invalid = [
      { from: day({ days: 5 }), to: day({ days: 1 }) },
      { from: day({ days: 0 }), to: day({ days: 366 }) },
      { ...range, accountIds: ['abc'] },
      { from: day({ days: 5 * 366 + 2 }), to: day({ days: 5 * 366 + 2 }) },
    ];
    for (const query of invalid) {
      const res = await helpers.getBalanceForecast(query);
      expect({ query, status: res.statusCode }).toEqual({ query, status: ERROR_CODES.ValidationError });
    }
    expect((await helpers.getBalanceForecast({ from: day({ days: 0 }), to: day({ days: 365 }) })).statusCode).toBe(200);
    expect(await helpers.getBalanceForecast({ ...range, accountIds: [account.id, account.id], raw: true })).toEqual({
      currencyCode: global.BASE_CURRENCY_CODE,
      days: oneAccount,
      excludedAccountIds: [],
    });

    const stranger = await helpers.provisionSecondUserWithBaseCurrency();
    const foreignAccount = await helpers.asUser({
      cookies: stranger.cookies,
      fn: () => helpers.createAccount({ raw: true }),
    });
    const foreign = await helpers.getBalanceForecast({ ...range, accountIds: [account.id, foreignAccount.id] });
    expect(foreign.statusCode).toBe(ERROR_CODES.NotFoundError);

    const asset = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ accountCategory: ACCOUNT_CATEGORIES.asset }),
      raw: true,
    });
    const archived = await helpers.createAccount({ raw: true });
    await helpers.updateAccount({ id: archived.id, payload: { status: ACCOUNT_STATUSES.archived }, raw: true });
    for (const unsupported of [asset, archived]) {
      const res = await helpers.getBalanceForecast({ ...range, accountIds: [account.id, unsupported.id] });
      expect({ id: unsupported.id, status: res.statusCode }).toEqual({
        id: unsupported.id,
        status: ERROR_CODES.ValidationError,
      });
    }
    expect(await helpers.getBalanceForecast({ ...range, raw: true })).toEqual(combined);

    // An account no rate converts is left out of the total and reported.
    const eurAccount = await helpers.createAccountIn({ currencyCode: 'EUR', initialBalance: 50 });
    const [eurRates] = (await connection.sequelize.query(
      `SELECT "baseCode", "quoteCode", "date", "rate", "source"
       FROM "ExchangeRates" WHERE "quoteCode" = 'EUR' OR "baseCode" = 'EUR'`,
    )) as [Array<Record<string, unknown>>, unknown];
    try {
      await connection.sequelize.query(`DELETE FROM "ExchangeRates" WHERE "quoteCode" = 'EUR' OR "baseCode" = 'EUR'`);
      await redisClient.del(`cross_rate:${day({ days: 0 })}:EUR:${global.BASE_CURRENCY_CODE}`);
      expect(
        await helpers.getBalanceForecast({
          ...range,
          accountIds: [account.id, usdAccount.id, eurAccount.id],
          raw: true,
        }),
      ).toEqual({ ...combined, excludedAccountIds: [eurAccount.id] });
    } finally {
      for (const row of eurRates) {
        await connection.sequelize.query(
          `INSERT INTO "ExchangeRates" ("baseCode", "quoteCode", "date", "rate", "source")
           VALUES (:baseCode, :quoteCode, :date, :rate, :source)`,
          { replacements: row },
        );
      }
    }

    // A manual row on a bank account without a seam never moves its balance.
    const bankAccount = await helpers.createAccount({
      payload: { ...helpers.buildAccountPayload({ initialBalance: 1000 }), type: ACCOUNT_TYPES.monobank },
      raw: true,
    });
    await post({ accountId: bankAccount.id, amount: 30, time: noonOf({ days: -1 }) });
    expect(await helpers.getBalanceForecast({ ...range, accountIds: [bankAccount.id], raw: true })).toEqual({
      currencyCode: global.BASE_CURRENCY_CODE,
      days: series({ from: -3, balances: Array(9).fill(1000) }),
      excludedAccountIds: [],
    });

    // With a seam, a manual row before it reshapes the earlier days and one from it on moves nothing.
    const linked = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 1000 }),
      raw: true,
    });
    await post({ accountId: linked.id, amount: 100, time: noonOf({ days: -10 }) });
    const { connectionId } = await helpers.bankDataProviders.connectProvider({
      providerType: BANK_PROVIDER_TYPE.LUNCHFLOW,
      credentials: { apiKey: VALID_LUNCHFLOW_API_KEY },
      raw: true,
    });
    global.mswMockServer.use(
      getLunchFlowTransactionsMock({ response: { transactions: [], total: 0 } }),
      getLunchFlowBalanceMock({
        accountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
        response: { balance: { amount: asDecimal(1200), currency: global.BASE_CURRENCY_CODE } },
      }),
    );
    await helpers.linkAccountToBankConnection({
      id: linked.id,
      connectionId,
      externalAccountId: String(LUNCHFLOW_EXTERNAL_ACCOUNT_ID),
      raw: true,
    });
    await post({ accountId: linked.id, amount: 30, time: startOfToday() });
    expect(
      await helpers.getBalanceForecast({
        from: day({ days: -11 }),
        to: day({ days: 0 }),
        accountIds: [linked.id],
        raw: true,
      }),
    ).toEqual({
      currencyCode: global.BASE_CURRENCY_CODE,
      days: series({ from: -11, balances: [1300, ...Array(11).fill(1200)] }),
      excludedAccountIds: [],
    });

    // Days follow the stored timezone: 20:00 UTC is 05:00 the next day in Tokyo.
    await helpers.patchUserSettings({ raw: true, patch: { timezone: 'Asia/Tokyo' } });
    const tokyo = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 1000 }),
      raw: true,
    });
    await post({ accountId: tokyo.id, amount: 100, time: `${day({ days: -2 })}T20:00:00.000Z` });
    expect(
      await helpers.getBalanceForecast({
        from: day({ days: -3 }),
        to: day({ days: -1 }),
        accountIds: [tokyo.id],
        raw: true,
      }),
    ).toEqual({
      currencyCode: global.BASE_CURRENCY_CODE,
      days: series({ from: -3, balances: [1000, 1000, 900] }),
      excludedAccountIds: [],
    });
  });

  it('warns about the first day a low-balance account is forecast below zero', async () => {
    expect(await helpers.getLowBalanceForecast({ raw: true })).toEqual([]);

    const savings = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 100 }),
      raw: true,
    });
    await plan({ accountId: savings.id, amount: 30, time: noonOf({ days: 2 }) });
    await plan({ accountId: savings.id, amount: 10, time: noonOf({ days: 5 }) });
    const insurance = await monthly({ name: 'Insurance', accountId: savings.id, amount: 90, days: 5 });

    const wallet = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ accountCategory: ACCOUNT_CATEGORIES.cash, initialBalance: 20 }),
      raw: true,
    });
    const phoneBill = await plan({ accountId: wallet.id, amount: 25, time: noonOf({ days: 2 }), note: 'Phone bill' });

    const creditCard = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ accountCategory: ACCOUNT_CATEGORIES.creditCard }),
      raw: true,
    });
    await plan({ accountId: creditCard.id, amount: 50, time: noonOf({ days: 1 }) });

    const alreadyNegative = await helpers.createAccount({ raw: true });
    await post({ accountId: alreadyNegative.id, amount: 10, time: startOfToday() });
    await plan({ accountId: alreadyNegative.id, amount: 5, time: noonOf({ days: 1 }) });

    const archived = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 10 }),
      raw: true,
    });
    await plan({ accountId: archived.id, amount: 20, time: noonOf({ days: 2 }) });
    await helpers.updateAccount({ id: archived.id, payload: { status: ACCOUNT_STATUSES.archived }, raw: true });

    const rainyDay = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ accountCategory: ACCOUNT_CATEGORIES.saving, initialBalance: 10 }),
      raw: true,
    });
    const unnamed = await plan({ accountId: rainyDay.id, amount: 25, time: noonOf({ days: 3 }) });
    const defaultCategory = (await helpers.getCategoriesList()).find(
      (category) => category.id === global.DEFAULT_CATEGORY_ID,
    );

    const farOff = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 10 }),
      raw: true,
    });
    await plan({ accountId: farOff.id, amount: 20, time: noonOf({ days: 15 }) });

    const horizonEdge = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 10 }),
      raw: true,
    });
    const lastDayPlan = await plan({ accountId: horizonEdge.id, amount: 20, time: noonOf({ days: 14 }), note: 'Edge' });

    // Past its match window, so never counted.
    const expired = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 10 }),
      raw: true,
    });
    await plan({ accountId: expired.id, amount: 20, time: noonOf({ days: -8 }) });

    const overdue = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 10 }),
      raw: true,
    });
    const overduePlan = await plan({ accountId: overdue.id, amount: 20, time: noonOf({ days: -2 }), note: 'Overdue' });

    const stranger = await helpers.provisionSecondUserWithBaseCurrency();
    await helpers.asUser({
      cookies: stranger.cookies,
      fn: async () => {
        const strangerAccount = await helpers.createAccount({
          payload: helpers.buildAccountPayload({ initialBalance: 10 }),
          raw: true,
        });
        const category = await helpers.addCustomCategory({ name: 'Stranger', color: '#888888', raw: true });
        await helpers.createPlannedTransaction({
          payload: { accountId: strangerAccount.id, amount: 20, time: noonOf({ days: 1 }), categoryId: category.id },
          raw: true,
        });
        expect((await helpers.getLowBalanceForecast({ raw: true })).map(({ accountId }) => accountId)).toEqual([
          strangerAccount.id,
        ]);
      },
    });

    expect(await helpers.getLowBalanceForecast({ raw: true })).toEqual([
      {
        accountId: overdue.id,
        date: day({ days: 1 }),
        balance: -10,
        currencyCode: global.BASE_CURRENCY_CODE,
        causedBy: { kind: 'planned', transactionId: overduePlan.id, name: 'Overdue', amount: -20 },
      },
      {
        accountId: wallet.id,
        date: day({ days: 2 }),
        balance: -5,
        currencyCode: global.BASE_CURRENCY_CODE,
        causedBy: { kind: 'planned', transactionId: phoneBill.id, name: 'Phone bill', amount: -25 },
      },
      {
        accountId: rainyDay.id,
        date: day({ days: 3 }),
        balance: -15,
        currencyCode: global.BASE_CURRENCY_CODE,
        causedBy: { kind: 'planned', transactionId: unnamed.id, name: defaultCategory!.name, amount: -25 },
      },
      {
        accountId: savings.id,
        date: day({ days: 5 }),
        balance: -30,
        currencyCode: global.BASE_CURRENCY_CODE,
        causedBy: { kind: 'recurring', subscriptionId: insurance.id, name: 'Insurance', amount: -90 },
      },
      {
        accountId: horizonEdge.id,
        date: day({ days: 14 }),
        balance: -10,
        currencyCode: global.BASE_CURRENCY_CODE,
        causedBy: { kind: 'planned', transactionId: lastDayPlan.id, name: 'Edge', amount: -20 },
      },
    ]);
  });
});
