import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { endOfMonth, format, startOfMonth, subDays, subMonths } from 'date-fns';

const day = (date: Date) => format(date, 'yyyy-MM-dd');

const TODAY = day(new Date());
const WEEK_AGO = day(subDays(new Date(), 7));

const createAsset = ({ value, creditLimit = 0 }: { value: number; creditLimit?: number }) =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({
      accountCategory: ACCOUNT_CATEGORIES.asset,
      initialBalance: value,
      creditLimit,
      valueAsOf: day(subMonths(new Date(), 3)),
    }),
    raw: true,
  });

const createCash = () =>
  helpers.createAccount({ payload: helpers.buildAccountPayload({ initialBalance: 1000 }), raw: true });

const combinedOnToday = async () => {
  const data = await helpers.getCombinedBalanceHistory({ from: WEEK_AGO, to: TODAY, raw: true });
  return { data, today: data.find((entry) => entry.date === TODAY)! };
};

/** Every series field except the total and `accountsBalance` (cash plus real assets), so a field added later without joining the total fails here. */
const sumOfSeries = (entry: object) =>
  Object.entries(entry)
    .filter(([key]) => !['date', 'totalBalance', 'accountsBalance'].includes(key))
    .reduce((sum, [, value]) => sum + (value as number), 0);

describe('[Stats] Asset accounts in net-worth reports', () => {
  it('puts an asset under realAssets and not in cash in net worth history', async () => {
    await createCash();
    await createAsset({ value: 500 });

    const { points } = await helpers.getNetWorthHistory({
      from: WEEK_AGO,
      to: TODAY,
      granularity: 'weekly',
      splitRealAssets: true,
      raw: true,
    });

    expect(points.at(-1)).toMatchObject({ assets: { cash: 1000, realAssets: 500 }, netWorth: 1500 });
  });

  it('reports an asset as realAssetsBalance, outside cashBalance, in combined history', async () => {
    await createCash();
    await createAsset({ value: 500 });

    const { data, today } = await combinedOnToday();

    expect(today).toMatchObject({
      cashBalance: 1000,
      realAssetsBalance: 500,
      accountsBalance: 1500,
      totalBalance: 1500,
    });
    for (const entry of data) {
      expect([entry.date, entry.totalBalance]).toEqual([entry.date, sumOfSeries(entry)]);
    }
  });

  it('returns a non-empty combined series for a user whose only account is an asset', async () => {
    await createAsset({ value: 500 });

    const { data, today } = await combinedOnToday();

    expect(data.length).toBeGreaterThan(0);
    expect(today).toMatchObject({ cashBalance: 0, realAssetsBalance: 500, totalBalance: 500 });
  });

  it('leaves an asset out of cashValue in net worth drivers', async () => {
    await createCash();
    await createAsset({ value: 500 });

    const lastMonth = subMonths(new Date(), 1);
    const { buckets } = await helpers.getNetWorthDrivers({
      from: day(startOfMonth(lastMonth)),
      to: day(endOfMonth(lastMonth)),
      granularity: 'monthly',
      raw: true,
    });

    expect(buckets[0]!.composition.cashValue).toBe(1000);
  });

  it('never nets the credit limit of an asset', async () => {
    await helpers.updateUserSettings({ raw: true, settings: { locale: 'en', includeCreditLimitInStats: true } });
    await createCash();
    await createAsset({ value: 500, creditLimit: 200 });

    const { today } = await combinedOnToday();
    expect(today).toMatchObject({ cashBalance: 1000, realAssetsBalance: 500, totalBalance: 1500 });

    const { points } = await helpers.getNetWorthHistory({
      from: WEEK_AGO,
      to: TODAY,
      granularity: 'weekly',
      splitRealAssets: true,
      raw: true,
    });
    expect(points.at(-1)).toMatchObject({ assets: { cash: 1000, realAssets: 500 }, netWorth: 1500 });

    expect(await helpers.getTotalBalance({ date: TODAY, raw: true })).toBe(1500);
  });
});
