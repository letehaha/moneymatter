import { ACCOUNT_CATEGORIES, type RecordId, TRANSACTION_TYPES, VEHICLE_CLASS } from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { afterAll, describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { startOfDay, subDays } from 'date-fns';

const createAsset = ({ currencyCode = global.BASE_CURRENCY.code }: { currencyCode?: string } = {}) =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({
      accountCategory: ACCOUNT_CATEGORIES.asset,
      initialBalance: 300_000,
      currencyCode,
    }),
    raw: true,
  });

const createCash = () =>
  helpers.createAccount({ payload: helpers.buildAccountPayload({ initialBalance: 100_000 }), raw: true });

const createRow = async ({
  accountId,
  linkedAssetId,
  amount,
  transactionType = TRANSACTION_TYPES.expense,
  time,
}: {
  accountId: RecordId;
  linkedAssetId?: RecordId;
  amount: number;
  transactionType?: TRANSACTION_TYPES;
  time?: Date;
}) => {
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId,
      linkedAssetId,
      amount,
      transactionType,
      ...(time && { time: time.toISOString() }),
    }),
    raw: true,
  });
  return tx;
};

const daysAgo = (days: number) => startOfDay(subDays(new Date(), days));

describe('GET /accounts/:id/linked-totals', () => {
  it('sums linked income and expenses, keeps not-counted rows apart and ignores planned and unlinked rows', async () => {
    const [cash, asset] = [await createCash(), await createAsset()];

    await createRow({
      accountId: cash.id,
      linkedAssetId: asset.id,
      amount: 500,
      transactionType: TRANSACTION_TYPES.income,
    });
    await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 1200 });
    const notCounted = await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 300 });
    await helpers.updateTransaction({ id: notCounted.id, payload: { excludeFromAssetTotals: true }, raw: true });
    await helpers.createPlannedTransaction({
      payload: helpers.buildTransactionPayload({ accountId: cash.id, linkedAssetId: asset.id, amount: 999 }),
      raw: true,
    });
    await createRow({ accountId: cash.id, amount: 50 });

    expect(await helpers.getAssetLinkedTotals({ id: asset.id, raw: true })).toEqual({
      currencyCode: global.BASE_CURRENCY.code,
      moneyIn: 500,
      moneyOut: -1200,
      net: -700,
      notCounted: { count: 1, amount: -300 },
    });
  });

  it('returns zeros for an asset without linked rows', async () => {
    const asset = await createAsset();

    expect(await helpers.getAssetLinkedTotals({ id: asset.id, raw: true })).toEqual({
      currencyCode: global.BASE_CURRENCY.code,
      moneyIn: 0,
      moneyOut: 0,
      net: 0,
      notCounted: { count: 0, amount: 0 },
    });
  });

  it('counts only rows on or after `from`', async () => {
    const [cash, asset] = [await createCash(), await createAsset()];
    await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 700, time: daysAgo(30) });
    await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 200, time: daysAgo(5) });

    const totals = await helpers.getAssetLinkedTotals({
      id: asset.id,
      from: daysAgo(15).toISOString(),
      raw: true,
    });
    expect([totals.moneyOut, totals.net]).toEqual([-200, -200]);

    expect((await helpers.getAssetLinkedTotals({ id: asset.id, raw: true })).moneyOut).toBe(-900);
  });

  it('counts only rows between `from` and `to`, both inclusive', async () => {
    const [cash, asset] = [await createCash(), await createAsset()];
    await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 700, time: daysAgo(30) });
    await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 200, time: daysAgo(20) });
    await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 50, time: daysAgo(10) });
    await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 5, time: daysAgo(5) });

    const between = await helpers.getAssetLinkedTotals({
      id: asset.id,
      from: daysAgo(20).toISOString(),
      to: daysAgo(10).toISOString(),
      raw: true,
    });
    expect(between.moneyOut).toBe(-250);

    const until = await helpers.getAssetLinkedTotals({ id: asset.id, to: daysAgo(20).toISOString(), raw: true });
    expect(until.moneyOut).toBe(-900);
  });

  describe('a row in another currency', () => {
    const RATE_DAY = daysAgo(10);

    afterAll(async () => {
      await helpers.clearExchangeRatesForDates({ dates: [RATE_DAY] });
    });

    it("converts it at the rate of the row's date into the asset currency", async () => {
      // 4 base units and 0.5 EUR per USD: 800 in the base currency is 100 EUR on that day.
      await helpers.seedUsdExchangeRates({ date: RATE_DAY, ratesPerUsd: { [global.BASE_CURRENCY.code]: 4, EUR: 0.5 } });
      await helpers.addUserCurrencies({ currencyCodes: ['EUR'] });
      const [cash, asset] = [await createCash(), await createAsset({ currencyCode: 'EUR' })];
      await createRow({ accountId: cash.id, linkedAssetId: asset.id, amount: 800, time: RATE_DAY });

      expect(await helpers.getAssetLinkedTotals({ id: asset.id, raw: true })).toEqual({
        currencyCode: 'EUR',
        moneyIn: 0,
        moneyOut: -100,
        net: -100,
        notCounted: { count: 0, amount: 0 },
      });
    });

    it("takes the stored ref amount of a row whose ref currency is the asset's", async () => {
      // 4 base units and 0.5 EUR per USD: 100 EUR is 800 in the base currency on that day.
      await helpers.seedUsdExchangeRates({ date: RATE_DAY, ratesPerUsd: { [global.BASE_CURRENCY.code]: 4, EUR: 0.5 } });
      await helpers.addUserCurrencies({ currencyCodes: ['EUR'] });
      const eurCash = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ currencyCode: 'EUR', initialBalance: 100_000 }),
        raw: true,
      });
      const asset = await createAsset();
      const row = await createRow({ accountId: eurCash.id, linkedAssetId: asset.id, amount: 100, time: RATE_DAY });
      expect([row.currencyCode, row.refCurrencyCode, row.refAmount]).toEqual(['EUR', global.BASE_CURRENCY.code, 800]);

      expect(await helpers.getAssetLinkedTotals({ id: asset.id, raw: true })).toEqual({
        currencyCode: global.BASE_CURRENCY.code,
        moneyIn: 0,
        moneyOut: -800,
        net: -800,
        notCounted: { count: 0, amount: 0 },
      });
    });
  });

  it('sums the rows linked to a vehicle', async () => {
    const cash = await createCash();
    const car = await helpers.createVehicle({
      name: 'Daily Driver',
      currencyCode: global.BASE_CURRENCY.code,
      make: 'Toyota',
      model: 'Corolla',
      year: 2020,
      vehicleClass: VEHICLE_CLASS.sedan,
      purchasePrice: 20_000,
      purchaseDate: '2022-01-01',
      raw: true,
    });
    await createRow({ accountId: cash.id, linkedAssetId: car.accountId, amount: 120 });
    await createRow({
      accountId: cash.id,
      linkedAssetId: car.accountId,
      amount: 30,
      transactionType: TRANSACTION_TYPES.income,
    });

    expect(await helpers.getAssetLinkedTotals({ id: car.accountId, raw: true })).toEqual({
      currencyCode: global.BASE_CURRENCY.code,
      moneyIn: 30,
      moneyOut: -120,
      net: -90,
      notCounted: { count: 0, amount: 0 },
    });
  });

  it('returns 404 for an account that is not an asset, an unknown one and one of another user', async () => {
    const cash = await createCash();
    const asset = await createAsset();
    const other = await helpers.provisionSecondUserWithBaseCurrency();

    for (const id of [cash.id, generateRandomRecordId()]) {
      expect((await helpers.getAssetLinkedTotals({ id })).statusCode).toBe(ERROR_CODES.NotFoundError);
    }
    const foreign = await helpers.asUser({
      cookies: other.cookies,
      fn: () => helpers.getAssetLinkedTotals({ id: asset.id }),
    });
    expect(foreign.statusCode).toBe(ERROR_CODES.NotFoundError);
  });

  it('rejects an invalid bound and a `from` after `to`', async () => {
    const asset = await createAsset();

    for (const range of [
      { from: '2026-13-01T00:00:00.000Z' },
      { to: 'yesterday' },
      { from: daysAgo(1).toISOString(), to: daysAgo(2).toISOString() },
    ]) {
      expect((await helpers.getAssetLinkedTotals({ id: asset.id, ...range })).statusCode).toBe(
        ERROR_CODES.ValidationError,
      );
    }
  });
});
