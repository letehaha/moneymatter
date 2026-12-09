import { ACCOUNT_CATEGORIES, type TransactionModel, asDecimal } from '@bt/shared/types';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { addDays, format, startOfDay, subDays } from 'date-fns';

const createAsset = (overrides: Partial<Parameters<typeof helpers.buildAccountPayload>[0]> = {}) =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({
      accountCategory: ACCOUNT_CATEGORIES.asset,
      initialBalance: 300_000,
      ...overrides,
    }),
    raw: true,
  });

const purchaseOf = async ({ id }: { id: string }) => {
  const { purchasePrice, otherPurchaseCosts, purchaseDate } = await helpers.getAccount({ id, raw: true });
  return { purchasePrice, otherPurchaseCosts, purchaseDate };
};

const expectRejected = ({
  res,
  statusCode = ERROR_CODES.ValidationError,
}: {
  res: { statusCode: number };
  statusCode?: number;
}) => expect(res.statusCode).toBe(statusCode);

const TODAY = startOfDay(new Date());
const JAN = subDays(TODAY, 90);
const FEB = subDays(TODAY, 60);
const MAR = subDays(TODAY, 30);
const day = (date: Date) => format(date, 'yyyy-MM-dd');

const valuationsOf = async ({ accountId }: { accountId: string }) => {
  const rows = (await helpers.getTransactions({
    accountIds: [accountId],
    raw: true,
  })) as unknown as TransactionModel[];
  return rows
    .filter((row) => row.valueSetTo !== null)
    .map(({ valueDate, valueSetTo }) => [valueDate, valueSetTo])
    .toSorted((a, b) => String(a[0]).localeCompare(String(b[0])));
};

const historyOn = async ({ accountId, dates }: { accountId: string; dates: Date[] }) => {
  const rows = await helpers.getBalanceHistory({ accountId, raw: true });
  return dates.map((date) => [day(date), helpers.balanceOn({ rows, date })]);
};

describe('Asset purchase fields', () => {
  it('stores them on create, rounded to the currency, and reads them back', async () => {
    const asset = await createAsset({
      purchasePrice: 250_000.125,
      otherPurchaseCosts: 12_000,
      purchaseDate: '2021-05-14',
    });

    expect(asset).toMatchObject({ purchasePrice: 250_000.13, otherPurchaseCosts: 12_000, purchaseDate: '2021-05-14' });
    expect(await purchaseOf({ id: asset.id })).toEqual({
      purchasePrice: 250_000.13,
      otherPurchaseCosts: 12_000,
      purchaseDate: '2021-05-14',
    });
  });

  it('is null when not sent', async () => {
    const asset = await createAsset();

    expect(await purchaseOf({ id: asset.id })).toEqual({
      purchasePrice: null,
      otherPurchaseCosts: null,
      purchaseDate: null,
    });
  });

  it('updates each field, keeps the others when omitted and clears with null', async () => {
    const asset = await createAsset({ purchasePrice: 100, otherPurchaseCosts: 10, purchaseDate: '2020-01-01' });

    await helpers.updateAccount({ id: asset.id, payload: { purchasePrice: 200 }, raw: true });
    expect(await purchaseOf({ id: asset.id })).toEqual({
      purchasePrice: 200,
      otherPurchaseCosts: 10,
      purchaseDate: '2020-01-01',
    });

    await helpers.updateAccount({ id: asset.id, payload: { name: 'Flat' }, raw: true });
    expect((await purchaseOf({ id: asset.id })).purchasePrice).toBe(200);

    await helpers.updateAccount({
      id: asset.id,
      payload: { purchasePrice: null, otherPurchaseCosts: null, purchaseDate: null },
      raw: true,
    });
    expect(await purchaseOf({ id: asset.id })).toEqual({
      purchasePrice: null,
      otherPurchaseCosts: null,
      purchaseDate: null,
    });
  });

  it('rejects them on an account that is not an asset', async () => {
    const createRes = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ purchasePrice: 100 }),
      raw: false,
    });
    expectRejected({ res: createRes });
    expect(helpers.extractResponse(createRes as unknown as helpers.CustomResponse<{ message: string }>).message).toBe(
      t({ key: 'accounts.purchaseFieldsAssetOnly' }),
    );

    const cash = await helpers.createAccount({ raw: true });
    for (const payload of [{ purchasePrice: 100 }, { otherPurchaseCosts: 5 }, { purchaseDate: '2020-01-01' }]) {
      expectRejected({ res: await helpers.updateAccount({ id: cash.id, payload }) });
    }
    expect(await purchaseOf({ id: cash.id })).toEqual({
      purchasePrice: null,
      otherPurchaseCosts: null,
      purchaseDate: null,
    });
  });

  it('rejects a negative amount and an invalid date', async () => {
    const asset = await createAsset();

    for (const payload of [{ purchasePrice: -1 }, { otherPurchaseCosts: -0.01 }, { purchaseDate: '2020-02-30' }]) {
      expect((await helpers.updateAccount({ id: asset.id, payload })).statusCode).toBe(ERROR_CODES.ValidationError);
    }
    expect(
      (
        await helpers.createAccount({
          payload: helpers.buildAccountPayload({ accountCategory: ACCOUNT_CATEGORIES.asset, purchasePrice: -5 }),
          raw: false,
        })
      ).statusCode,
    ).toBe(ERROR_CODES.ValidationError);
  });

  it("only lets the owner set them on another user's asset", async () => {
    const asset = await createAsset();
    const other = await helpers.provisionSecondUserWithBaseCurrency();

    const res = await helpers.asUser({
      cookies: other.cookies,
      fn: () => helpers.updateAccount({ id: asset.id, payload: { purchasePrice: 1 } }),
    });
    expect(res.statusCode).toBe(ERROR_CODES.NotFoundError);
    expect((await purchaseOf({ id: asset.id })).purchasePrice).toBeNull();
  });

  it('never moves the balance, the balance history or the net worth when dated on the first value', async () => {
    const asset = await createAsset();
    const today = format(new Date(), 'yyyy-MM-dd');
    const state = async () => {
      const { currentBalance, refCurrentBalance, initialBalance } = await helpers.getAccount({
        id: asset.id,
        raw: true,
      });
      return {
        account: { currentBalance, refCurrentBalance, initialBalance },
        history: await helpers.getBalanceHistory({ accountId: asset.id, raw: true }),
        netWorth: await helpers.getNetWorthHistory({
          from: format(subDays(new Date(), 60), 'yyyy-MM-dd'),
          to: today,
          granularity: 'monthly',
          raw: true,
        }),
      };
    };
    const before = await state();

    await helpers.updateAccount({
      id: asset.id,
      payload: { purchasePrice: 900_000, otherPurchaseCosts: 50_000, purchaseDate: today },
      raw: true,
    });

    expect(await state()).toEqual(before);
  });

  describe('purchase valuation', () => {
    it('steps the history up on the purchase date at the purchase price', async () => {
      const asset = await createAsset({ purchasePrice: 200_000, purchaseDate: day(JAN) });

      expect(asset.currentBalance).toBe(300_000);
      expect(await valuationsOf({ accountId: asset.id })).toEqual([
        [day(JAN), 200_000],
        [day(TODAY), 300_000],
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [subDays(JAN, 1), JAN, FEB, TODAY] })).toEqual([
        [day(subDays(JAN, 1)), 0],
        [day(JAN), 200_000],
        [day(FEB), 200_000],
        [day(TODAY), 300_000],
      ]);
    });

    it('seeds nothing without a price, on or after the first value, or before 2000', async () => {
      for (const overrides of [
        { purchaseDate: day(JAN) },
        { purchasePrice: 200_000, purchaseDate: day(TODAY) },
        { purchasePrice: 200_000, purchaseDate: day(MAR), valueAsOf: day(FEB) },
        { purchasePrice: 200_000, purchaseDate: '1999-12-31' },
      ]) {
        const asset = await createAsset(overrides);
        expect(asset.id).toBeDefined();
        expect((await valuationsOf({ accountId: asset.id })).length).toBe(1);
      }
    });

    it('follows edits of the purchase date and price, and goes when either is cleared', async () => {
      const asset = await createAsset({ purchasePrice: 200_000, purchaseDate: day(JAN) });

      await helpers.updateAccount({ id: asset.id, payload: { purchaseDate: day(FEB) }, raw: true });
      expect(await valuationsOf({ accountId: asset.id })).toEqual([
        [day(FEB), 200_000],
        [day(TODAY), 300_000],
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [JAN, FEB] })).toEqual([
        [day(JAN), 0],
        [day(FEB), 200_000],
      ]);

      await helpers.updateAccount({ id: asset.id, payload: { purchasePrice: 250_000 }, raw: true });
      expect(await valuationsOf({ accountId: asset.id })).toEqual([
        [day(FEB), 250_000],
        [day(TODAY), 300_000],
      ]);

      for (const purchaseDate of [day(TODAY), '1999-12-31', null]) {
        await helpers.updateAccount({ id: asset.id, payload: { purchaseDate }, raw: true });
        expect(await valuationsOf({ accountId: asset.id })).toEqual([[day(TODAY), 300_000]]);
      }
      await helpers.updateAccount({ id: asset.id, payload: { purchaseDate: day(FEB) }, raw: true });

      await helpers.updateAccount({ id: asset.id, payload: { purchasePrice: null }, raw: true });
      expect(await valuationsOf({ accountId: asset.id })).toEqual([[day(TODAY), 300_000]]);
      expect(await historyOn({ accountId: asset.id, dates: [FEB] })).toEqual([[day(FEB), 0]]);
      expect((await helpers.getAccount({ id: asset.id, raw: true })).currentBalance).toBe(300_000);
    });

    it('seeds an asset created before its purchase details once they are added', async () => {
      const asset = await createAsset();

      await helpers.updateAccount({
        id: asset.id,
        payload: { purchasePrice: 200_000, purchaseDate: day(JAN) },
        raw: true,
      });

      expect(await valuationsOf({ accountId: asset.id })).toEqual([
        [day(JAN), 200_000],
        [day(TODAY), 300_000],
      ]);
    });

    it('keeps a value the user sets on the purchase date through later purchase edits', async () => {
      const asset = await createAsset({ purchasePrice: 200_000, purchaseDate: day(JAN) });
      await helpers.balanceAdjustment({
        id: asset.id,
        payload: { targetBalance: asDecimal(210_000), time: day(JAN) },
        raw: true,
      });

      await helpers.updateAccount({ id: asset.id, payload: { purchasePrice: 250_000 }, raw: true });

      expect(await valuationsOf({ accountId: asset.id })).toEqual([
        [day(JAN), 210_000],
        [day(TODAY), 300_000],
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [addDays(JAN, 1)] })).toEqual([
        [day(addDays(JAN, 1)), 210_000],
      ]);
    });

    it('keeps the purchase value when it is the only value left', async () => {
      const asset = await createAsset({ purchasePrice: 200_000, purchaseDate: day(JAN) });
      const rows = (await helpers.getTransactions({
        accountIds: [asset.id],
        raw: true,
      })) as unknown as TransactionModel[];
      const todayValue = rows.find((row) => row.valueDate === day(TODAY))!;
      expect((await helpers.deleteTransaction({ id: todayValue.id })).statusCode).toBe(200);

      await helpers.updateAccount({ id: asset.id, payload: { purchasePrice: 250_000 }, raw: true });

      expect(await valuationsOf({ accountId: asset.id })).toEqual([[day(JAN), 200_000]]);
      expect((await helpers.getAccount({ id: asset.id, raw: true })).currentBalance).toBe(200_000);
    });
  });
});
