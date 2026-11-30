import {
  ACCOUNT_CATEGORIES,
  type RecordId,
  type TransactionModel,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  asDecimal,
} from '@bt/shared/types';
import { VENTURE_CASH_FLOW_MODE, VENTURE_EVENT_TYPE } from '@bt/shared/types/venture';
import { t } from '@i18n/index';
import { afterEach, describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { addDays, format, startOfDay, subDays } from 'date-fns';

const TODAY = startOfDay(new Date());
const YESTERDAY = subDays(TODAY, 1);
const JAN = subDays(TODAY, 90);
const FEB = subDays(TODAY, 60);
const MAR = subDays(TODAY, 30);

const day = (date: Date) => format(date, 'yyyy-MM-dd');

const createAsset = ({ value, valueAsOf, currencyCode }: { value: number; valueAsOf?: Date; currencyCode?: string }) =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({
      accountCategory: ACCOUNT_CATEGORIES.asset,
      initialBalance: value,
      ...(valueAsOf && { valueAsOf: day(valueAsOf) }),
      ...(currencyCode && { currencyCode }),
    }),
    raw: true,
  });

const setValue = ({ accountId, value, time }: { accountId: string; value: number; time: string }) =>
  helpers.balanceAdjustment({ id: accountId, payload: { targetBalance: asDecimal(value), time }, raw: true });

const currentBalanceOf = async ({ accountId }: { accountId: string }) =>
  (await helpers.getAccount({ id: accountId, raw: true })).currentBalance;

const valuationsOf = async ({ accountId }: { accountId: string }) => {
  const rows = (await helpers.getTransactions({ accountIds: [accountId], raw: true })) as unknown as TransactionModel[];
  return rows
    .filter((row) => row.valueSetTo !== null)
    .map(({ valueDate, valueSetTo, amount, transactionType, refAmount }) => ({
      valueDate,
      valueSetTo,
      amount,
      transactionType,
      refAmount,
    }))
    .toSorted((a, b) => a.valueDate!.localeCompare(b.valueDate!));
};

/** Balance history on each date, as `[yyyy-MM-dd, amount]` pairs so a failure names the day. */
const historyOn = async ({ accountId, dates }: { accountId: string; dates: Date[] }) => {
  const rows = await helpers.getBalanceHistory({ accountId, raw: true });
  return dates.map((date) => [day(date), helpers.balanceOn({ rows, date })]);
};

const around = (date: Date) => [subDays(date, 1), date, addDays(date, 1)];

const at = ({ date, hour }: { date: Date; hour: number }) => `${day(date)}T${String(hour).padStart(2, '0')}:00:00.000Z`;

const errorMessageOf = (res: unknown) =>
  helpers.extractResponse(res as helpers.CustomResponse<{ message: string }>).message;

const createCash = () =>
  helpers.createAccount({ payload: helpers.buildAccountPayload({ initialBalance: 1000 }), raw: true });

const transfer = async ({
  fromId,
  toId,
  amount,
  time,
}: {
  fromId: RecordId;
  toId: RecordId;
  amount: number;
  time: string;
}) => {
  const [from, to] = await helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({ accountId: fromId, amount, time }),
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAmount: amount,
      destinationAccountId: toId,
    },
    raw: true,
  });
  return { from: from!, to: to! };
};

/** Every row of the account, by id, with the fields a category change must leave alone. */
const rowsOf = async ({ accountId }: { accountId: string }) => {
  const rows = (await helpers.getTransactions({ accountIds: [accountId], raw: true })) as unknown as TransactionModel[];
  return rows
    .map(({ id, amount, transactionType, valueSetTo, valueDate }) => ({
      id,
      amount,
      transactionType,
      valueSetTo,
      valueDate,
    }))
    .toSorted((a, b) => a.id.localeCompare(b.id));
};

describe('Asset valuations', () => {
  it('opens an asset at its value and keeps it when a backdated valuation is added', async () => {
    const asset = await createAsset({ value: 500 });
    expect(asset.initialBalance).toBe(0);
    expect(asset.currentBalance).toBe(500);

    await setValue({ accountId: asset.id, value: 300, time: day(JAN) });

    expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
    expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
      { valueDate: day(JAN), valueSetTo: 300, amount: 300, transactionType: TRANSACTION_TYPES.income },
      { valueDate: day(TODAY), valueSetTo: 500, amount: 200, transactionType: TRANSACTION_TYPES.income },
    ]);
    expect(await historyOn({ accountId: asset.id, dates: [...around(JAN), YESTERDAY, TODAY] })).toEqual([
      [day(subDays(JAN, 1)), 0],
      [day(JAN), 300],
      [day(addDays(JAN, 1)), 300],
      [day(YESTERDAY), 300],
      [day(TODAY), 500],
    ]);
  });

  it('keeps a later valuation when an earlier date is valued between two others', async () => {
    const asset = await createAsset({ value: 120, valueAsOf: MAR });
    await setValue({ accountId: asset.id, value: 100, time: day(JAN) });
    await setValue({ accountId: asset.id, value: 150, time: day(FEB) });

    expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
    expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
      { valueDate: day(JAN), valueSetTo: 100, amount: 100, transactionType: TRANSACTION_TYPES.income },
      { valueDate: day(FEB), valueSetTo: 150, amount: 50, transactionType: TRANSACTION_TYPES.income },
      { valueDate: day(MAR), valueSetTo: 120, amount: 30, transactionType: TRANSACTION_TYPES.expense },
    ]);
    expect(
      await historyOn({ accountId: asset.id, dates: [...around(JAN), ...around(FEB), ...around(MAR), TODAY] }),
    ).toEqual([
      [day(subDays(JAN, 1)), 0],
      [day(JAN), 100],
      [day(addDays(JAN, 1)), 100],
      [day(subDays(FEB, 1)), 100],
      [day(FEB), 150],
      [day(addDays(FEB, 1)), 150],
      [day(subDays(MAR, 1)), 150],
      [day(MAR), 120],
      [day(addDays(MAR, 1)), 120],
      [day(TODAY), 120],
    ]);
  });

  it('stores a zero delta when an inserted valuation equals the next one', async () => {
    const asset = await createAsset({ value: 120, valueAsOf: MAR });
    await setValue({ accountId: asset.id, value: 100, time: day(JAN) });
    await setValue({ accountId: asset.id, value: 120, time: day(FEB) });

    expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
    expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
      { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
      { valueDate: day(FEB), valueSetTo: 120, amount: 20 },
      { valueDate: day(MAR), valueSetTo: 120, amount: 0 },
    ]);
    expect(
      await historyOn({ accountId: asset.id, dates: [...around(JAN), ...around(FEB), ...around(MAR), TODAY] }),
    ).toEqual([
      [day(subDays(JAN, 1)), 0],
      [day(JAN), 100],
      [day(addDays(JAN, 1)), 100],
      [day(subDays(FEB, 1)), 100],
      [day(FEB), 120],
      [day(addDays(FEB, 1)), 120],
      [day(subDays(MAR, 1)), 120],
      [day(MAR), 120],
      [day(addDays(MAR, 1)), 120],
      [day(TODAY), 120],
    ]);
  });

  it('replaces the valuation of a date when the same UTC date is valued again', async () => {
    const asset = await createAsset({ value: 500 });
    await setValue({ accountId: asset.id, value: 300, time: `${day(FEB)}T08:00:00.000Z` });
    await setValue({ accountId: asset.id, value: 350, time: `${day(FEB)}T20:00:00.000Z` });

    expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
    expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
      { valueDate: day(FEB), valueSetTo: 350, amount: 350 },
      { valueDate: day(TODAY), valueSetTo: 500, amount: 150 },
    ]);
    expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), YESTERDAY, TODAY] })).toEqual([
      [day(subDays(FEB, 1)), 0],
      [day(FEB), 350],
      [day(addDays(FEB, 1)), 350],
      [day(YESTERDAY), 350],
      [day(TODAY), 500],
    ]);
  });

  it('returns the posted yyyy-MM-dd as the valuation date and stores it at noon UTC', async () => {
    const asset = await createAsset({ value: 500 });

    const result = await setValue({ accountId: asset.id, value: 420, time: day(FEB) });

    expect(result.previousBalance).toBe(500);
    expect(result.newBalance).toBe(500);
    expect(result.transaction).toMatchObject({ valueDate: day(FEB), valueSetTo: 420, amount: 420 });
    expect(new Date(result.transaction!.time).toISOString()).toBe(`${day(FEB)}T12:00:00.000Z`);
    expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), YESTERDAY, TODAY] })).toEqual([
      [day(subDays(FEB, 1)), 0],
      [day(FEB), 420],
      [day(addDays(FEB, 1)), 420],
      [day(YESTERDAY), 420],
      [day(TODAY), 500],
    ]);
  });

  it('moves only the history before the first valuation when the initial balance changes', async () => {
    const asset = await createAsset({ value: 120 });
    await setValue({ accountId: asset.id, value: 100, time: day(JAN) });

    const updated = await helpers.updateAccount({ id: asset.id, payload: { initialBalance: 50 }, raw: true });

    expect(updated.initialBalance).toBe(50);
    expect(updated.currentBalance).toBe(120);
    expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
      { valueDate: day(JAN), valueSetTo: 100, amount: 50 },
      { valueDate: day(TODAY), valueSetTo: 120, amount: 20 },
    ]);
    expect(await historyOn({ accountId: asset.id, dates: [...around(JAN), YESTERDAY, TODAY] })).toEqual([
      [day(subDays(JAN, 1)), 50],
      [day(JAN), 100],
      [day(addDays(JAN, 1)), 100],
      [day(YESTERDAY), 100],
      [day(TODAY), 120],
    ]);
  });

  it('rejects a current balance edit on an asset and leaves it untouched', async () => {
    const asset = await createAsset({ value: 120 });

    const res = await helpers.updateAccount({ id: asset.id, payload: { currentBalance: 999 } });

    expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
    expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
    expect(await historyOn({ accountId: asset.id, dates: [YESTERDAY, TODAY] })).toEqual([
      [day(YESTERDAY), 0],
      [day(TODAY), 120],
    ]);
  });

  describe('foreign-currency asset', () => {
    const JAN_NEXT = addDays(JAN, 1);

    afterEach(async () => {
      await helpers.clearExchangeRatesForDates({ dates: [JAN, JAN_NEXT, YESTERDAY, TODAY] });
    });

    it('keeps the target exact in the account currency and values the history at each day’s rate', async () => {
      await helpers.seedInrAedRates({ depositDate: JAN, laterDates: [JAN_NEXT, YESTERDAY, TODAY] });
      await helpers.addUserCurrencies({ currencyCodes: ['INR'] });

      const asset = await createAsset({ value: 64_000, currencyCode: 'INR' });
      await setValue({ accountId: asset.id, value: 32_000, time: day(JAN) });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(64_000);
      const [janValuation, todayValuation] = await valuationsOf({ accountId: asset.id });
      expect(janValuation).toMatchObject({ valueDate: day(JAN), valueSetTo: 32_000, amount: 32_000 });
      expect(todayValuation).toMatchObject({ valueDate: day(TODAY), valueSetTo: 64_000, amount: 32_000 });
      expect(janValuation!.refAmount).toEqualRefValue(32_000 * helpers.INR_TO_AED_AT_DEPOSIT);
      expect(todayValuation!.refAmount).toEqualRefValue(32_000 * helpers.INR_TO_AED_AFTER);

      const rows = await helpers.getBalanceHistory({ accountId: asset.id, raw: true });
      expect(helpers.balanceOn({ rows, date: subDays(JAN, 1) })).toBe(0);
      expect(helpers.balanceOn({ rows, date: JAN })).toEqualRefValue(32_000 * helpers.INR_TO_AED_AT_DEPOSIT);
      expect(helpers.balanceOn({ rows, date: JAN_NEXT })).toEqualRefValue(32_000 * helpers.INR_TO_AED_AFTER);
      expect(helpers.balanceOn({ rows, date: YESTERDAY })).toEqualRefValue(32_000 * helpers.INR_TO_AED_AFTER);
      expect(helpers.balanceOn({ rows, date: TODAY })).toEqualRefValue(64_000 * helpers.INR_TO_AED_AFTER);
    }, 60_000);
  });

  describe('valuation date bounds', () => {
    const TOO_EARLY = '1999-12-31';
    const TOO_LATE = day(addDays(TODAY, 3));

    it.each([
      [TOO_EARLY, 'accounts.valuationDateTooEarly'],
      [TOO_LATE, 'accounts.valuationDateInFuture'],
    ])('refuses to create an asset valued as of %s', async (valueAsOf, key) => {
      const res = await helpers.createAccount({
        payload: helpers.buildAccountPayload({
          accountCategory: ACCOUNT_CATEGORIES.asset,
          initialBalance: 500,
          valueAsOf,
        }),
        raw: false,
      });

      expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
      expect(errorMessageOf(res)).toBe(t({ key }));
    });

    it.each([
      [TOO_EARLY, 'accounts.valuationDateTooEarly'],
      [TOO_LATE, 'accounts.valuationDateInFuture'],
    ])('refuses to set an asset value as of %s and leaves the asset untouched', async (time, key) => {
      const asset = await createAsset({ value: 500 });

      const res = await helpers.balanceAdjustment({ id: asset.id, payload: { targetBalance: asDecimal(300), time } });

      expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
      expect(errorMessageOf(res)).toBe(t({ key }));
      expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(TODAY), valueSetTo: 500, amount: 500 },
      ]);
    });

    it('ignores valueAsOf on a category that is not value-tracked', async () => {
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ initialBalance: 1000, valueAsOf: day(JAN) }),
        raw: true,
      });

      expect(account.initialBalance).toBe(1000);
      expect(account.currentBalance).toBe(1000);
      expect(await helpers.getTransactions({ accountIds: [account.id], raw: true })).toEqual([]);
    });
  });

  it('keeps Adjust balance on an ordinary account as a fixed delta with no valuation', async () => {
    const account = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 1000 }),
      raw: true,
    });

    const result = await setValue({ accountId: account.id, value: 1500, time: day(FEB) });

    expect(result.transaction).toMatchObject({
      amount: 500,
      transactionType: TRANSACTION_TYPES.income,
      valueSetTo: null,
      valueDate: null,
    });
    expect(result.newBalance).toBe(1500);
    expect(await currentBalanceOf({ accountId: account.id })).toBe(1500);
    expect(await historyOn({ accountId: account.id, dates: [...around(FEB), TODAY] })).toEqual([
      [day(subDays(FEB, 1)), 1000],
      [day(FEB), 1500],
      [day(addDays(FEB, 1)), 1500],
      [day(TODAY), 1500],
    ]);
  });

  describe('rows around valuations', () => {
    it('re-derives a later valuation around a transfer and flips its sign when it is set lower', async () => {
      const cash = await createCash();
      const asset = await createAsset({ value: 120, valueAsOf: MAR });
      await setValue({ accountId: asset.id, value: 100, time: day(JAN) });

      await transfer({ fromId: cash.id, toId: asset.id, amount: 20, time: at({ date: FEB, hour: 10 }) });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100, transactionType: TRANSACTION_TYPES.income },
        { valueDate: day(MAR), valueSetTo: 120, amount: 0 },
      ]);
      expect(
        await historyOn({ accountId: asset.id, dates: [...around(JAN), ...around(FEB), ...around(MAR), TODAY] }),
      ).toEqual([
        [day(subDays(JAN, 1)), 0],
        [day(JAN), 100],
        [day(addDays(JAN, 1)), 100],
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 120],
        [day(addDays(FEB, 1)), 120],
        [day(subDays(MAR, 1)), 120],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(TODAY), 120],
      ]);

      await setValue({ accountId: asset.id, value: 100, time: day(MAR) });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(100);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 100, amount: 20, transactionType: TRANSACTION_TYPES.expense },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), ...around(MAR), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 120],
        [day(addDays(FEB, 1)), 120],
        [day(subDays(MAR, 1)), 120],
        [day(MAR), 100],
        [day(addDays(MAR, 1)), 100],
        [day(TODAY), 100],
      ]);
    });

    it('keeps the typed value over a transfer later that date and adds a transfer on the next date', async () => {
      const cash = await createCash();
      const asset = await createAsset({ value: 300, valueAsOf: FEB });

      await transfer({ fromId: cash.id, toId: asset.id, amount: 50, time: at({ date: FEB, hour: 15 }) });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(300);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(FEB), valueSetTo: 300, amount: 250 },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 0],
        [day(FEB), 300],
        [day(addDays(FEB, 1)), 300],
        [day(TODAY), 300],
      ]);

      await transfer({ fromId: cash.id, toId: asset.id, amount: 40, time: at({ date: addDays(FEB, 1), hour: 10 }) });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(340);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(FEB), valueSetTo: 300, amount: 250 },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 0],
        [day(FEB), 300],
        [day(addDays(FEB, 1)), 340],
        [day(TODAY), 340],
      ]);
    });

    it('re-derives the later valuation when a transfer before it is trashed and restored', async () => {
      const cash = await createCash();
      const asset = await createAsset({ value: 120, valueAsOf: MAR });
      await setValue({ accountId: asset.id, value: 100, time: day(JAN) });
      const { to } = await transfer({ fromId: cash.id, toId: asset.id, amount: 20, time: at({ date: FEB, hour: 10 }) });

      expect((await helpers.deleteTransaction({ id: to.id })).statusCode).toBe(200);

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await currentBalanceOf({ accountId: cash.id })).toBe(1000);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 20, transactionType: TRANSACTION_TYPES.income },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), ...around(MAR), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 100],
        [day(addDays(FEB, 1)), 100],
        [day(subDays(MAR, 1)), 100],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(TODAY), 120],
      ]);

      await helpers.restoreTrash({ transactionIds: [to.id], raw: true });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await currentBalanceOf({ accountId: cash.id })).toBe(980);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 0 },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), ...around(MAR), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 120],
        [day(addDays(FEB, 1)), 120],
        [day(subDays(MAR, 1)), 120],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(TODAY), 120],
      ]);
    });

    it('re-derives the later valuation when a valuation is trashed and restored', async () => {
      const asset = await createAsset({ value: 120, valueAsOf: MAR });
      await setValue({ accountId: asset.id, value: 100, time: day(JAN) });
      const { transaction: feb } = await setValue({ accountId: asset.id, value: 150, time: day(FEB) });

      expect((await helpers.deleteTransaction({ id: feb!.id })).statusCode).toBe(200);

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 20, transactionType: TRANSACTION_TYPES.income },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), ...around(MAR), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 100],
        [day(addDays(FEB, 1)), 100],
        [day(subDays(MAR, 1)), 100],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(TODAY), 120],
      ]);

      await helpers.restoreTrash({ transactionIds: [feb!.id], raw: true });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(FEB), valueSetTo: 150, amount: 50 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 30, transactionType: TRANSACTION_TYPES.expense },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), ...around(MAR), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 150],
        [day(addDays(FEB, 1)), 150],
        [day(subDays(MAR, 1)), 150],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(TODAY), 120],
      ]);
    });

    it('keeps one effective valuation per date across trash, set again, restore and a third set', async () => {
      const asset = await createAsset({ value: 500 });
      const { transaction: first } = await setValue({ accountId: asset.id, value: 300, time: day(FEB) });
      const febHistory = () => historyOn({ accountId: asset.id, dates: [...around(FEB), YESTERDAY, TODAY] });
      const febValuations = async () =>
        (await valuationsOf({ accountId: asset.id })).filter((row) => row.valueDate === day(FEB));

      await helpers.deleteTransaction({ id: first!.id });
      expect(await febHistory()).toEqual([
        [day(subDays(FEB, 1)), 0],
        [day(FEB), 0],
        [day(addDays(FEB, 1)), 0],
        [day(YESTERDAY), 0],
        [day(TODAY), 500],
      ]);

      await setValue({ accountId: asset.id, value: 350, time: day(FEB) });
      await helpers.restoreTrash({ transactionIds: [first!.id], raw: true });

      // Both rows keep their target until the next set; the newer one is the effective value.
      expect(await febValuations()).toHaveLength(2);
      expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
      expect(await febHistory()).toEqual([
        [day(subDays(FEB, 1)), 0],
        [day(FEB), 350],
        [day(addDays(FEB, 1)), 350],
        [day(YESTERDAY), 350],
        [day(TODAY), 500],
      ]);

      await setValue({ accountId: asset.id, value: 400, time: day(FEB) });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
      expect(await febValuations()).toEqual([expect.objectContaining({ valueSetTo: 400 })]);
      expect(await febHistory()).toEqual([
        [day(subDays(FEB, 1)), 0],
        [day(FEB), 400],
        [day(addDays(FEB, 1)), 400],
        [day(YESTERDAY), 400],
        [day(TODAY), 500],
      ]);
    });

    it('re-derives the later valuation when an ordinary row changes amount, moves past it, or leaves the asset', async () => {
      const cash = await createCash();
      const asset = await createAsset({ value: 120, valueAsOf: MAR });
      await setValue({ accountId: asset.id, value: 100, time: day(JAN) });
      const [income] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: asset.id,
          amount: 20,
          transactionType: TRANSACTION_TYPES.income,
          time: at({ date: FEB, hour: 10 }),
        }),
        raw: true,
      });
      const MAR_LATER = addDays(MAR, 5);
      const historyDates = [...around(FEB), ...around(MAR), ...around(MAR_LATER), TODAY];

      await helpers.updateTransaction({ id: income.id, payload: { amount: 50 }, raw: true });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 30, transactionType: TRANSACTION_TYPES.expense },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: historyDates })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 150],
        [day(addDays(FEB, 1)), 150],
        [day(subDays(MAR, 1)), 150],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(subDays(MAR_LATER, 1)), 120],
        [day(MAR_LATER), 120],
        [day(addDays(MAR_LATER, 1)), 120],
        [day(TODAY), 120],
      ]);

      await helpers.updateTransaction({
        id: income.id,
        payload: { time: at({ date: MAR_LATER, hour: 10 }) },
        raw: true,
      });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(170);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 20, transactionType: TRANSACTION_TYPES.income },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: historyDates })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 100],
        [day(addDays(FEB, 1)), 100],
        [day(subDays(MAR, 1)), 100],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(subDays(MAR_LATER, 1)), 120],
        [day(MAR_LATER), 170],
        [day(addDays(MAR_LATER, 1)), 170],
        [day(TODAY), 170],
      ]);

      await helpers.updateTransaction({ id: income.id, payload: { accountId: cash.id }, raw: true });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await currentBalanceOf({ accountId: cash.id })).toBe(1050);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 20, transactionType: TRANSACTION_TYPES.income },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: historyDates })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 100],
        [day(addDays(FEB, 1)), 100],
        [day(subDays(MAR, 1)), 100],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(subDays(MAR_LATER, 1)), 120],
        [day(MAR_LATER), 120],
        [day(addDays(MAR_LATER, 1)), 120],
        [day(TODAY), 120],
      ]);
    });

    it('re-derives the later valuation when a planned row before it becomes real', async () => {
      const asset = await createAsset({ value: 120, valueAsOf: MAR });
      await setValue({ accountId: asset.id, value: 100, time: day(JAN) });
      const [planned] = await helpers.createPlannedTransaction({
        payload: {
          accountId: asset.id,
          amount: 20,
          transactionType: TRANSACTION_TYPES.income,
          time: at({ date: FEB, hour: 10 }),
        },
        raw: true,
      });

      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), amount: 100 },
        { valueDate: day(MAR), amount: 20 },
      ]);

      await helpers.updateTransaction({ id: planned.id, payload: { isPlanned: false }, raw: true });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(120);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 100, amount: 100 },
        { valueDate: day(MAR), valueSetTo: 120, amount: 0 },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(FEB), ...around(MAR), TODAY] })).toEqual([
        [day(subDays(FEB, 1)), 100],
        [day(FEB), 120],
        [day(addDays(FEB, 1)), 120],
        [day(subDays(MAR, 1)), 120],
        [day(MAR), 120],
        [day(addDays(MAR, 1)), 120],
        [day(TODAY), 120],
      ]);
    });
  });

  describe('protected valuation rows', () => {
    it('rejects edits that would move a valuation and linking it as a transfer, but allows a note edit', async () => {
      const cash = await createCash();
      const asset = await createAsset({ value: 500 });
      const { transaction: valuation } = await setValue({ accountId: asset.id, value: 300, time: day(JAN) });
      const [cashExpense] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: cash.id,
          amount: 300,
          time: at({ date: JAN, hour: 12 }),
        }),
        raw: true,
      });

      const rejectedEdits = [
        { amount: 250 },
        { transactionType: TRANSACTION_TYPES.expense },
        { accountId: cash.id },
        { transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer },
        { time: at({ date: FEB, hour: 12 }) },
        { isPlanned: true },
      ];
      for (const payload of rejectedEdits) {
        const res = await helpers.updateTransaction({ id: valuation!.id, payload });
        expect([payload, res.statusCode, errorMessageOf(res)]).toEqual([
          payload,
          ERROR_CODES.ValidationError,
          t({ key: 'transactions.valuationReadonlyFields' }),
        ]);
      }

      for (const ids of [
        [valuation!.id, cashExpense.id],
        [cashExpense.id, valuation!.id],
      ] as [RecordId, RecordId][]) {
        const res = await helpers.linkTransactions({ payload: { ids: [ids] } });
        expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
        expect(errorMessageOf(res)).toBe(t({ key: 'transactions.linkValuationNotAllowed' }));
      }

      const noteEdit = await helpers.updateTransaction({
        id: valuation!.id,
        payload: { note: 'Appraisal', amount: 300, time: at({ date: JAN, hour: 12 }) },
      });
      expect(noteEdit.statusCode).toBe(200);

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 300, amount: 300 },
        { valueDate: day(TODAY), valueSetTo: 500, amount: 200 },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(JAN), YESTERDAY, TODAY] })).toEqual([
        [day(subDays(JAN, 1)), 0],
        [day(JAN), 300],
        [day(addDays(JAN, 1)), 300],
        [day(YESTERDAY), 300],
        [day(TODAY), 500],
      ]);
    });

    it('accepts a note edit that resends the stored time without milliseconds and still refuses a date change', async () => {
      const account = await createCash();
      const storedTime = `${day(JAN)}T10:00:30.123Z`;
      const { transaction: adjustment } = await setValue({ accountId: account.id, value: 1500, time: storedTime });
      await helpers.updateAccount({
        id: account.id,
        payload: { accountCategory: ACCOUNT_CATEGORIES.asset },
        raw: true,
      });
      const storedTimeOf = async () => {
        const rows = (await helpers.getTransactions({
          accountIds: [account.id],
          raw: true,
        })) as unknown as TransactionModel[];
        return new Date(rows.find((row) => row.id === adjustment!.id)!.time).toISOString();
      };
      expect(await storedTimeOf()).toBe(storedTime);
      const valuations = await valuationsOf({ accountId: account.id });

      const noteEdit = await helpers.updateTransaction({
        id: adjustment!.id,
        payload: { note: 'Appraisal', time: `${day(JAN)}T10:00:30Z` },
      });
      expect(noteEdit.statusCode).toBe(200);
      expect(await storedTimeOf()).toBe(storedTime);
      expect(await valuationsOf({ accountId: account.id })).toEqual(valuations);
      expect(await currentBalanceOf({ accountId: account.id })).toBe(1500);

      const dateChange = await helpers.updateTransaction({
        id: adjustment!.id,
        payload: { note: 'Appraisal', time: at({ date: FEB, hour: 10 }) },
      });
      expect([dateChange.statusCode, errorMessageOf(dateChange)]).toEqual([
        ERROR_CODES.ValidationError,
        t({ key: 'transactions.valuationReadonlyFields' }),
      ]);
    });

    it('rejects linking a valuation to a portfolio or a venture event and keeps it pinned', async () => {
      const cash = await createCash();
      const asset = await createAsset({ value: 500, valueAsOf: JAN });
      const { transaction: valuation } = await setValue({ accountId: asset.id, value: 300, time: day(FEB) });
      const createCashExpense = async ({ amount }: { amount: number }) => {
        const [tx] = await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({ accountId: cash.id, amount, time: at({ date: FEB, hour: 12 }) }),
          raw: true,
        });
        return tx!;
      };
      const cashExpense = await createCashExpense({ amount: 100 });
      const otherCashExpense = await createCashExpense({ amount: 200 });
      const portfolio = await helpers.createPortfolio({ raw: true });
      const deal = await helpers.createVentureDeal({
        payload: helpers.buildVentureDealPayload({ currencyCode: global.BASE_CURRENCY.code }),
        raw: true,
      });
      const linkedEventPayload = ({ transactionId }: { transactionId: string }) => ({
        type: VENTURE_EVENT_TYPE.initial_investment,
        eventDate: day(FEB),
        cashFlowMode: VENTURE_CASH_FLOW_MODE.linked,
        transactionIds: [transactionId],
      });

      const portfolioLink = await helpers.linkTransactionToPortfolio({
        transactionId: valuation!.id,
        payload: { portfolioId: portfolio.id },
      });
      expect(portfolioLink.statusCode).toBe(ERROR_CODES.ValidationError);
      expect(errorMessageOf(portfolioLink)).toBe(t({ key: 'transactions.linkValuationNotAllowed' }));
      const ventureLink = await helpers.createVentureEvent({
        dealId: deal.id,
        payload: linkedEventPayload({ transactionId: valuation!.id }),
      });
      expect(ventureLink.statusCode).toBe(ERROR_CODES.ValidationError);
      expect(errorMessageOf(ventureLink)).toBe(t({ key: 'transactions.linkValuationNotAllowed' }));

      const controlPortfolioLink = await helpers.linkTransactionToPortfolio({
        transactionId: cashExpense.id,
        payload: { portfolioId: portfolio.id },
      });
      expect(controlPortfolioLink.statusCode).toBe(200);
      const controlVentureLink = await helpers.createVentureEvent({
        dealId: deal.id,
        payload: linkedEventPayload({ transactionId: otherCashExpense.id }),
      });
      expect(controlVentureLink.statusCode).toBe(200);

      await transfer({ fromId: cash.id, toId: asset.id, amount: 20, time: at({ date: subDays(FEB, 10), hour: 12 }) });

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(300);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 500 },
        { valueDate: day(FEB), valueSetTo: 300, amount: 220, transactionType: TRANSACTION_TYPES.expense },
      ]);
    });
  });

  describe('category change', () => {
    it('turns the adjustments of a converted account into valuations and keeps them through a round trip', async () => {
      const account = await createCash();
      await setValue({ accountId: account.id, value: 1500, time: day(JAN) });
      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          time: at({ date: FEB, hour: 10 }),
        }),
        raw: true,
      });
      await setValue({ accountId: account.id, value: 1200, time: day(MAR) });
      const FEB_LATER = addDays(FEB, 5);
      const historyDates = [...around(JAN), ...around(FEB), ...around(FEB_LATER), ...around(MAR), TODAY];

      await helpers.updateAccount({
        id: account.id,
        payload: { accountCategory: ACCOUNT_CATEGORIES.asset },
        raw: true,
      });

      expect(await currentBalanceOf({ accountId: account.id })).toBe(1200);
      expect(await valuationsOf({ accountId: account.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 1500, amount: 500 },
        { valueDate: day(MAR), valueSetTo: 1200, amount: 200, transactionType: TRANSACTION_TYPES.expense },
        { valueDate: day(TODAY), valueSetTo: 1200, amount: 0 },
      ]);

      await setValue({ accountId: account.id, value: 2000, time: day(FEB_LATER) });

      expect(await currentBalanceOf({ accountId: account.id })).toBe(1200);
      expect(await valuationsOf({ accountId: account.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 1500, amount: 500 },
        { valueDate: day(FEB_LATER), valueSetTo: 2000, amount: 600, transactionType: TRANSACTION_TYPES.income },
        { valueDate: day(MAR), valueSetTo: 1200, amount: 800, transactionType: TRANSACTION_TYPES.expense },
        { valueDate: day(TODAY), valueSetTo: 1200, amount: 0 },
      ]);
      const history = await historyOn({ accountId: account.id, dates: historyDates });
      expect(history).toEqual([
        [day(subDays(JAN, 1)), 1000],
        [day(JAN), 1500],
        [day(addDays(JAN, 1)), 1500],
        [day(subDays(FEB, 1)), 1500],
        [day(FEB), 1400],
        [day(addDays(FEB, 1)), 1400],
        [day(subDays(FEB_LATER, 1)), 1400],
        [day(FEB_LATER), 2000],
        [day(addDays(FEB_LATER, 1)), 2000],
        [day(subDays(MAR, 1)), 2000],
        [day(MAR), 1200],
        [day(addDays(MAR, 1)), 1200],
        [day(TODAY), 1200],
      ]);

      const asAsset = await rowsOf({ accountId: account.id });

      await helpers.updateAccount({
        id: account.id,
        payload: { accountCategory: ACCOUNT_CATEGORIES.general },
        raw: true,
      });

      expect(await currentBalanceOf({ accountId: account.id })).toBe(1200);
      expect(await rowsOf({ accountId: account.id })).toEqual(
        asAsset.map((row) => ({ ...row, valueSetTo: null, valueDate: null })),
      );
      expect(await historyOn({ accountId: account.id, dates: historyDates })).toEqual(history);

      await helpers.updateAccount({
        id: account.id,
        payload: { accountCategory: ACCOUNT_CATEGORIES.asset },
        raw: true,
      });

      expect(await currentBalanceOf({ accountId: account.id })).toBe(1200);
      expect(await rowsOf({ accountId: account.id })).toEqual(asAsset);
      expect(await historyOn({ accountId: account.id, dates: historyDates })).toEqual(history);
    });

    it('values a converted date only at its last adjustment and keeps the earlier one fixed', async () => {
      const cash = await createCash();
      const account = await createCash();
      const first = await setValue({ accountId: account.id, value: 1500, time: at({ date: JAN, hour: 10 }) });
      const last = await setValue({ accountId: account.id, value: 1520, time: at({ date: JAN, hour: 14 }) });

      await helpers.updateAccount({
        id: account.id,
        payload: { accountCategory: ACCOUNT_CATEGORIES.asset },
        raw: true,
      });

      expect(await currentBalanceOf({ accountId: account.id })).toBe(1520);
      expect(await valuationsOf({ accountId: account.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 1520, amount: 20, transactionType: TRANSACTION_TYPES.income },
        { valueDate: day(TODAY), valueSetTo: 1520, amount: 0 },
      ]);
      const rows = await rowsOf({ accountId: account.id });
      expect(rows.find((row) => row.id === first.transaction!.id)).toMatchObject({
        amount: 500,
        valueSetTo: null,
      });
      expect(rows.find((row) => row.id === last.transaction!.id)).toMatchObject({ amount: 20, valueSetTo: 1520 });

      await transfer({ fromId: cash.id, toId: account.id, amount: 10, time: at({ date: JAN, hour: 8 }) });

      expect(await currentBalanceOf({ accountId: account.id })).toBe(1520);
      expect(await valuationsOf({ accountId: account.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 1520, amount: 10, transactionType: TRANSACTION_TYPES.income },
        { valueDate: day(TODAY), valueSetTo: 1520, amount: 0 },
      ]);
      expect((await rowsOf({ accountId: account.id })).find((row) => row.id === first.transaction!.id)).toMatchObject({
        amount: 500,
        valueSetTo: null,
      });
    });
  });

  describe('category change edge cases', () => {
    it('clears the target of a trashed valuation on conversion, so it restores as a plain adjustment', async () => {
      const asset = await createAsset({ value: 500 });
      const { transaction: feb } = await setValue({ accountId: asset.id, value: 300, time: day(FEB) });
      expect((await helpers.deleteTransaction({ id: feb!.id })).statusCode).toBe(200);

      await helpers.updateAccount({
        id: asset.id,
        payload: { accountCategory: ACCOUNT_CATEGORIES.general },
        raw: true,
      });
      await helpers.restoreTrash({ transactionIds: [feb!.id], raw: true });

      expect((await rowsOf({ accountId: asset.id })).find((row) => row.id === feb!.id)).toMatchObject({
        amount: 300,
        valueSetTo: null,
        valueDate: null,
      });
      expect(await currentBalanceOf({ accountId: asset.id })).toBe(800);

      const edit = await helpers.updateTransaction({ id: feb!.id, payload: { amount: 250 } });

      expect(edit.statusCode).toBe(200);
      expect(await currentBalanceOf({ accountId: asset.id })).toBe(750);
    });

    it('values a converted account through today and keeps a future-dated row after that valuation', async () => {
      const account = await createCash();
      const FUTURE = addDays(TODAY, 10);
      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          time: at({ date: FUTURE, hour: 12 }),
        }),
        raw: true,
      });
      expect(await currentBalanceOf({ accountId: account.id })).toBe(900);

      await helpers.updateAccount({
        id: account.id,
        payload: { accountCategory: ACCOUNT_CATEGORIES.asset },
        raw: true,
      });

      expect(await currentBalanceOf({ accountId: account.id })).toBe(900);
      expect(await valuationsOf({ accountId: account.id })).toMatchObject([
        { valueDate: day(TODAY), valueSetTo: 1000, amount: 0 },
      ]);
      expect(await historyOn({ accountId: account.id, dates: [TODAY, subDays(FUTURE, 1), FUTURE] })).toEqual([
        [day(TODAY), 1000],
        [day(subDays(FUTURE, 1)), 1000],
        [day(FUTURE), 900],
      ]);
    });
  });

  describe('reports before the first valuation', () => {
    it('back-fills net worth before a backdated first valuation from the opening balance and moves the earliest date', async () => {
      const asset = await createAsset({ value: 500 });
      await setValue({ accountId: asset.id, value: 300, time: day(JAN) });

      const { points } = await helpers.getNetWorthHistory({
        from: day(subDays(JAN, 28)),
        to: day(TODAY),
        granularity: 'weekly',
        splitRealAssets: true,
        raw: true,
      });
      const beforeValuation = points.filter((point) => point.date < day(subDays(JAN, 1)));
      const afterValuation = points.filter((point) => point.date >= day(JAN) && point.date < day(TODAY));

      expect(beforeValuation.length).toBeGreaterThan(0);
      expect(afterValuation.length).toBeGreaterThan(0);
      for (const point of beforeValuation) {
        expect([point.date, point.assets.realAssets, point.netWorth]).toEqual([point.date, 0, 0]);
      }
      for (const point of afterValuation) {
        expect([point.date, point.assets.realAssets, point.assets.cash]).toEqual([point.date, 300, 0]);
      }
      expect(points.at(-1)).toMatchObject({ assets: { realAssets: 500, cash: 0 }, netWorth: 500 });

      expect(await helpers.getEarliestTransactionDate({ raw: true })).toBe(day(JAN));
    });
  });
});
