import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { format, subDays } from 'date-fns';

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

  it('never moves the balance, the balance history or the net worth', async () => {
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
});
