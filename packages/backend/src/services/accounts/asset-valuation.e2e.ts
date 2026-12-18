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
import * as mcpHelpers from '@tests/helpers/mcp';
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

/** Every row of the account, by id. */
const rowsOf = async ({ accountId }: { accountId: string }) => {
  const rows = (await helpers.getTransactions({ accountIds: [accountId], raw: true })) as unknown as TransactionModel[];
  return rows
    .map(({ id, amount, time, transactionType, transferNature, transferId, valueSetTo, valueDate }) => ({
      id,
      amount,
      time,
      transactionType,
      transferNature,
      transferId,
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

  it('values a sold asset at zero and keeps its earlier values', async () => {
    const asset = await createAsset({ value: 500, valueAsOf: JAN });
    await setValue({ accountId: asset.id, value: 0, time: day(FEB) });

    expect(await currentBalanceOf({ accountId: asset.id })).toBe(0);
    expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
      { valueDate: day(JAN), valueSetTo: 500, amount: 500, transactionType: TRANSACTION_TYPES.income },
      { valueDate: day(FEB), valueSetTo: 0, amount: 500, transactionType: TRANSACTION_TYPES.expense },
    ]);
    expect(await historyOn({ accountId: asset.id, dates: [...around(JAN), ...around(FEB), TODAY] })).toEqual([
      [day(subDays(JAN, 1)), 0],
      [day(JAN), 500],
      [day(addDays(JAN, 1)), 500],
      [day(subDays(FEB, 1)), 500],
      [day(FEB), 0],
      [day(addDays(FEB, 1)), 0],
      [day(TODAY), 0],
    ]);
  });

  it('refuses a negative value and leaves the asset untouched', async () => {
    const asset = await createAsset({ value: 500 });

    const res = await helpers.balanceAdjustment({ id: asset.id, payload: { targetBalance: asDecimal(-100) } });

    expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
    expect(errorMessageOf(res)).toBe(t({ key: 'accounts.valueTrackedNegativeValue' }));
    expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
    expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
      { valueDate: day(TODAY), valueSetTo: 500, amount: 500 },
    ]);
  });

  it.each([
    { name: 'today', valueAsOf: undefined },
    { name: 'a past date', valueAsOf: day(JAN) },
  ])('refuses to create an asset with a negative value as of $name', async ({ valueAsOf }) => {
    const res = await helpers.createAccount({
      payload: helpers.buildAccountPayload({
        accountCategory: ACCOUNT_CATEGORIES.asset,
        initialBalance: -500,
        valueAsOf,
      }),
      raw: false,
    });

    expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
    expect(errorMessageOf(res)).toBe(t({ key: 'accounts.valueTrackedNegativeValue' }));
    expect(
      (await helpers.getAccounts()).filter(({ accountCategory }) => accountCategory === ACCOUNT_CATEGORIES.asset),
    ).toEqual([]);
  });

  it('refuses a negative opening value through an account edit and leaves the asset untouched', async () => {
    const asset = await createAsset({ value: 120 });
    await setValue({ accountId: asset.id, value: 100, time: day(JAN) });

    const res = await helpers.updateAccount({ id: asset.id, payload: { initialBalance: -50 } });

    expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
    expect(errorMessageOf(res)).toBe(t({ key: 'accounts.valueTrackedNegativeValue' }));
    expect((await helpers.getAccount({ id: asset.id, raw: true })).initialBalance).toBe(0);
    expect(await historyOn({ accountId: asset.id, dates: [subDays(JAN, 1), JAN, TODAY] })).toEqual([
      [day(subDays(JAN, 1)), 0],
      [day(JAN), 100],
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
    expect(errorMessageOf(res)).toBe(t({ key: 'accounts.valueTrackedUseSetValue' }));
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

  it('gives a valuation only the note it was set with', async () => {
    const asset = await createAsset({ value: 500, valueAsOf: MAR });
    const { transaction } = await helpers.balanceAdjustment({
      id: asset.id,
      payload: { targetBalance: asDecimal(600), time: day(TODAY), note: 'Appraisal' },
      raw: true,
    });

    const rows = (await helpers.getTransactions({
      accountIds: [asset.id],
      raw: true,
    })) as unknown as TransactionModel[];
    expect(rows.find((row) => row.valueSetTo === 500)!.note).toBe('');
    expect(transaction!.note).toBe('Appraisal');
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
      note: t({ key: 'balanceAdjustment.defaultNote' }),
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

  describe('trashed and restored valuations', () => {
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

      // Until the next set both rows are live; the newer one is the effective value.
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
      const liveRows = await rowsOf({ accountId: asset.id });
      expect(liveRows.map((row) => row.valueSetTo).toSorted()).toEqual([400, 500]);
      expect(liveRows.map((row) => row.id)).not.toContain(first!.id);
      expect((await helpers.getTrash({ raw: true })).map((entry) => entry.id)).toEqual([first!.id]);
      const historyAfterThirdSet = [
        [day(subDays(FEB, 1)), 0],
        [day(FEB), 400],
        [day(addDays(FEB, 1)), 400],
        [day(YESTERDAY), 400],
        [day(TODAY), 500],
      ];
      expect(await febHistory()).toEqual(historyAfterThirdSet);

      expect((await helpers.restoreTrash({ transactionIds: [first!.id] })).statusCode).toBe(200);
      expect((await rowsOf({ accountId: asset.id })).map((row) => row.id)).toContain(first!.id);
      expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
      expect(await febHistory()).toEqual(historyAfterThirdSet);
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

    it('rejects a valuation as a payment leg or in a refund link and keeps it pinned', async () => {
      const cash = await createCash();
      const asset = await createAsset({ value: 500 });
      const { transaction: valuation } = await setValue({ accountId: asset.id, value: 300, time: day(JAN) });
      expect(valuation!.transactionType).toBe(TRANSACTION_TYPES.income);
      const [cashExpense] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: cash.id,
          amount: 300,
          time: at({ date: JAN, hour: 12 }),
        }),
        raw: true,
      });

      const paymentLeg = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: cash.id,
          amount: 50,
          transactionType: TRANSACTION_TYPES.income,
          paymentLegs: [{ transactionId: valuation!.id }],
        }),
      });
      expect([paymentLeg.statusCode, errorMessageOf(paymentLeg)]).toEqual([
        ERROR_CODES.ValidationError,
        t({ key: 'transactions.paymentLinkNotAllowed' }),
      ]);

      const refundOfValuation = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: cash.id,
          amount: 50,
          transactionType: TRANSACTION_TYPES.expense,
          refundForTxId: valuation!.id,
        }),
      });
      const valuationAsRefund = await helpers.updateTransaction({
        id: valuation!.id,
        payload: { refundsTxId: cashExpense.id },
      });
      for (const res of [refundOfValuation, valuationAsRefund]) {
        expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
      }

      expect(await helpers.getTransactions({ accountIds: [cash.id], raw: true })).toHaveLength(1);
      expect(await currentBalanceOf({ accountId: cash.id })).toBe(700);
      expect(await currentBalanceOf({ accountId: asset.id })).toBe(500);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 300, amount: 300 },
        { valueDate: day(TODAY), valueSetTo: 500, amount: 200 },
      ]);
      expect(await historyOn({ accountId: asset.id, dates: [...around(JAN), TODAY] })).toEqual([
        [day(subDays(JAN, 1)), 0],
        [day(JAN), 300],
        [day(addDays(JAN, 1)), 300],
        [day(TODAY), 500],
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

      expect(await currentBalanceOf({ accountId: asset.id })).toBe(300);
      expect(await valuationsOf({ accountId: asset.id })).toMatchObject([
        { valueDate: day(JAN), valueSetTo: 500 },
        { valueDate: day(FEB), valueSetTo: 300, amount: 200, transactionType: TRANSACTION_TYPES.expense },
      ]);
    });
  });

  describe('ordinary rows on an asset', () => {
    const setup = async () => {
      const cash = await createCash();
      const otherCash = await createCash();
      const asset = await createAsset({ value: 500, valueAsOf: FEB });
      const [row] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: cash.id,
          amount: 100,
          time: at({ date: MAR, hour: 10 }),
        }),
        raw: true,
      });
      const { transaction: adjustment } = await setValue({ accountId: cash.id, value: 1500, time: day(JAN) });
      const { from: transferOut } = await transfer({
        fromId: cash.id,
        toId: otherCash.id,
        amount: 50,
        time: at({ date: MAR, hour: 11 }),
      });
      const portfolio = await helpers.createPortfolio({ raw: true });
      await helpers.accountToPortfolioTransfer({
        portfolioId: portfolio.id,
        payload: { accountId: cash.id, amount: '200', date: day(MAR) },
        raw: true,
      });

      return { cash, otherCash, asset, row, adjustment: adjustment!, transferOut, portfolio };
    };
    type Context = Awaited<ReturnType<typeof setup>>;

    const stateOf = async ({ accountIds }: { accountIds: RecordId[] }) => {
      const states: unknown[] = [];
      for (const accountId of accountIds) {
        const history = await helpers.getBalanceHistory({ accountId, raw: true });
        states.push({
          balance: await currentBalanceOf({ accountId }),
          rows: await rowsOf({ accountId }),
          history: history.map((entry) => [helpers.dateKey({ date: entry.date }), entry.amount]),
        });
      }
      return states;
    };

    const rowPayload = ({ accountId, ...overrides }: Parameters<typeof helpers.buildTransactionPayload>[0]) =>
      helpers.buildTransactionPayload({ accountId, amount: 20, time: at({ date: MAR, hour: 12 }), ...overrides });

    const transferTo = ({ accountId }: { accountId: RecordId }) => ({
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAmount: 20,
      destinationAccountId: accountId,
    });

    const cases: { name: string; write: (ctx: Context) => Promise<{ statusCode: number }> }[] = [
      ...Object.values(TRANSACTION_TYPES).flatMap((transactionType) => [
        {
          name: `an ${transactionType}`,
          write: ({ asset }: Context) =>
            helpers.createTransaction({ payload: rowPayload({ accountId: asset.id, transactionType }) }),
        },
        {
          name: `an out-of-wallet ${transactionType}`,
          write: ({ asset }: Context) =>
            helpers.createTransaction({
              payload: rowPayload({
                accountId: asset.id,
                transactionType,
                transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
              }),
            }),
        },
      ]),
      {
        name: 'a transfer in',
        write: ({ cash, asset }) =>
          helpers.createTransaction({
            payload: rowPayload({ accountId: cash.id, ...transferTo({ accountId: asset.id }) }),
          }),
      },
      {
        name: 'a transfer out',
        write: ({ cash, asset }) =>
          helpers.createTransaction({
            payload: rowPayload({ accountId: asset.id, ...transferTo({ accountId: cash.id }) }),
          }),
      },
      {
        name: 'a planned row',
        write: ({ asset }) => helpers.createPlannedTransaction({ payload: rowPayload({ accountId: asset.id }) }),
      },
      {
        name: 'a part of a multi-account payment',
        write: ({ cash, asset }) =>
          helpers.createTransaction({
            payload: rowPayload({ accountId: cash.id, paymentLegs: [{ accountId: asset.id, amount: 5 }] }),
          }),
      },
      {
        name: 'an expense moved onto it',
        write: ({ row, asset }) => helpers.updateTransaction({ id: row.id, payload: { accountId: asset.id } }),
      },
      {
        name: 'an Adjust balance row moved onto it',
        write: ({ adjustment, asset }) =>
          helpers.updateTransaction({ id: adjustment.id, payload: { accountId: asset.id } }),
      },
      {
        name: 'an expense turned into a transfer to it',
        write: ({ row, asset }) =>
          helpers.updateTransaction({ id: row.id, payload: transferTo({ accountId: asset.id }) }),
      },
      {
        name: 'a transfer re-pointed to it',
        write: ({ transferOut, asset }) =>
          helpers.updateTransaction({ id: transferOut.id, payload: { destinationAccountId: asset.id } }),
      },
      {
        name: 'a transfer from it to a portfolio',
        write: ({ portfolio, asset }) =>
          helpers.accountToPortfolioTransfer({
            portfolioId: portfolio.id,
            payload: { accountId: asset.id, amount: '20', date: day(MAR) },
          }),
      },
      {
        name: 'a transfer from a portfolio to it',
        write: ({ portfolio, asset }) =>
          helpers.portfolioToAccountTransfer({
            portfolioId: portfolio.id,
            payload: { accountId: asset.id, amount: '20', currencyCode: global.BASE_CURRENCY.code, date: day(MAR) },
          }),
      },
    ];

    it.each(cases)('rejects $name and leaves every account untouched', async ({ write }) => {
      const ctx = await setup();
      const accountIds = [ctx.asset.id, ctx.cash.id, ctx.otherCash.id];
      const before = await stateOf({ accountIds });

      const res = await write(ctx);

      expect(res.statusCode).toBe(ERROR_CODES.ValidationError);
      expect(errorMessageOf(res)).toBe(t({ key: 'transactions.assetAccountReadonly' }));
      expect(await stateOf({ accountIds })).toEqual(before);
    });
  });

  describe('category change', () => {
    afterEach(async () => {
      await mcpHelpers.cleanupTestOAuthData();
    });

    it.each([
      { name: 'to an asset', from: ACCOUNT_CATEGORIES.general, to: ACCOUNT_CATEGORIES.asset },
      { name: 'from an asset', from: ACCOUNT_CATEGORIES.asset, to: ACCOUNT_CATEGORIES.general },
    ])('rejects a change $name through REST and MCP and changes nothing', async ({ from, to }) => {
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ accountCategory: from, initialBalance: 1000, name: 'Flat' }),
        raw: true,
      });
      await setValue({ accountId: account.id, value: 1500, time: day(JAN) });
      const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read', 'finance:write'] });
      const updateThroughMcp = async (body: { accountCategory: ACCOUNT_CATEGORIES; name: string }) => {
        const res = await mcpHelpers.callMcpTool({
          token,
          name: 'update_account',
          args: { accountId: account.id, ...body },
        });
        const { result } = mcpHelpers.readMcpMessage({ res });
        const [content] = result!.content as { text: string }[];
        return { isError: result!.isError === true, text: content!.text };
      };
      const state = async () => {
        const { accountCategory, name, currentBalance, initialBalance } = await helpers.getAccount({
          id: account.id,
          raw: true,
        });
        return {
          accountCategory,
          name,
          currentBalance,
          initialBalance,
          rows: await rowsOf({ accountId: account.id }),
          history: await historyOn({ accountId: account.id, dates: [...around(JAN), YESTERDAY, TODAY] }),
        };
      };
      const before = await state();
      const message = t({ key: 'accounts.assetCategoryImmutable' });

      const rest = await helpers.updateAccount({ id: account.id, payload: { accountCategory: to, name: 'Renamed' } });
      expect([rest.statusCode, errorMessageOf(rest)]).toEqual([ERROR_CODES.ValidationError, message]);
      expect(await state()).toEqual(before);

      const mcp = await updateThroughMcp({ accountCategory: to, name: 'Renamed' });
      expect(mcp).toEqual({ isError: true, text: expect.stringContaining(message) });
      expect(await state()).toEqual(before);

      await helpers.updateAccount({ id: account.id, payload: { accountCategory: from, name: 'Renamed' }, raw: true });
      expect(await state()).toEqual({ ...before, name: 'Renamed' });

      expect((await updateThroughMcp({ accountCategory: from, name: 'Renamed again' })).isError).toBe(false);
      expect(await state()).toEqual({ ...before, name: 'Renamed again' });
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

      const accountRangeBeforeValuation = await helpers.getBalanceHistory({
        accountId: asset.id,
        from: day(subDays(JAN, 28)),
        to: day(subDays(JAN, 2)),
        raw: true,
      });
      expect(accountRangeBeforeValuation.map((row) => row.amount)).toEqual([0]);

      const loan = await helpers.createLoan({
        payload: helpers.buildCreateLoanPayload({ currencyCode: global.BASE_CURRENCY_CODE, startDate: '2020-06-15' }),
        raw: true,
      });
      expect(
        await helpers.getBalanceHistory({ accountId: loan.id, from: '2019-01-01', to: '2019-12-31', raw: true }),
      ).toEqual([]);
    });
  });
});
