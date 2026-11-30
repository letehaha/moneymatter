import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  API_ERROR_CODES,
  RESOURCE_TYPES,
  type RecordId,
  SHARE_PERMISSIONS,
  VEHICLE_CLASS,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { format, subDays } from 'date-fns';

const today = () => format(new Date(), 'yyyy-MM-dd');

const createAccountOf = ({ category, value = 300_000 }: { category: ACCOUNT_CATEGORIES; value?: number }) =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({ accountCategory: category, initialBalance: value }),
    raw: true,
  });

const createAsset = () => createAccountOf({ category: ACCOUNT_CATEGORIES.asset });

const createCar = () =>
  helpers.createVehicle({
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

const createLoan = (overrides: Record<string, unknown> = {}) =>
  helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({ currencyCode: global.BASE_CURRENCY.code, ...overrides }),
    raw: true,
  });

const securedBy = async ({ loanId }: { loanId: string }) =>
  (await helpers.getLoanById({ id: loanId, raw: true })).loanDetails.securedByAccountId;

const expectRejected = (res: { statusCode: number; body: { response: unknown } }) => {
  expect(res.statusCode).toBe(422);
  expect(res.body.response).toMatchObject({
    code: API_ERROR_CODES.validationError,
    message: t({ key: 'loans.securedByInvalidAccount' }),
  });
};

describe('Loan collateral', () => {
  it('links on create, reads back, and is null when not sent', async () => {
    const asset = await createAsset();
    const linked = await createLoan({ securedByAccountId: asset.id });
    const plain = await createLoan();

    expect(linked.loanDetails.securedByAccountId).toBe(asset.id);
    expect(plain.loanDetails.securedByAccountId).toBeNull();

    const listed = await helpers.getLoans({ raw: true });
    expect(new Map(listed.map((loan) => [loan.id, loan.loanDetails.securedByAccountId]))).toEqual(
      new Map([
        [linked.id, asset.id],
        [plain.id, null],
      ]),
    );
  });

  it('links on PATCH, keeps the link on an unrelated PATCH, and unlinks with null', async () => {
    const asset = await createAsset();
    const loan = await createLoan();

    const linked = await helpers.updateLoan({ id: loan.id, payload: { securedByAccountId: asset.id }, raw: true });
    expect(linked.loanDetails.securedByAccountId).toBe(asset.id);

    await helpers.updateLoan({ id: loan.id, payload: { lenderName: 'Other bank' }, raw: true });
    expect(await securedBy({ loanId: loan.id })).toBe(asset.id);

    const unlinked = await helpers.updateLoan({ id: loan.id, payload: { securedByAccountId: null }, raw: true });
    expect(unlinked.loanDetails.securedByAccountId).toBeNull();
  });

  it('lets two loans share one asset', async () => {
    const asset = await createAsset();
    const first = await createLoan({ securedByAccountId: asset.id });
    const second = await createLoan({ securedByAccountId: asset.id });

    expect(await securedBy({ loanId: first.id })).toBe(asset.id);
    expect(await securedBy({ loanId: second.id })).toBe(asset.id);
  });

  it('links a vehicle by its account id and rejects its vehicle id', async () => {
    const car = await createCar();
    const loan = await createLoan({ securedByAccountId: car.accountId });
    expect(loan.loanDetails.securedByAccountId).toBe(car.accountId);

    expectRejected(await helpers.updateLoan({ id: loan.id, payload: { securedByAccountId: car.id } }));
    expect(await securedBy({ loanId: loan.id })).toBe(car.accountId);
  });

  it.each([ACCOUNT_CATEGORIES.cash, ACCOUNT_CATEGORIES.investment])(
    'rejects a %s account on create and on PATCH',
    async (category) => {
      const account = await createAccountOf({ category });
      const loan = await createLoan();

      expectRejected(
        await helpers.createLoan({ payload: helpers.buildCreateLoanPayload({ securedByAccountId: account.id }) }),
      );
      expectRejected(await helpers.updateLoan({ id: loan.id, payload: { securedByAccountId: account.id } }));
      expect(await helpers.getLoans({ raw: true })).toHaveLength(1);
    },
  );

  it('rejects a loan, an unknown account and an account of another user', async () => {
    const loan = await createLoan();
    const otherLoan = await createLoan();
    const foreignAsset = await helpers.asUser({
      cookies: (await helpers.provisionSecondUserWithBaseCurrency()).cookies,
      fn: createAsset,
    });

    for (const id of [otherLoan.id, generateRandomRecordId(), foreignAsset.id as RecordId]) {
      expectRejected(await helpers.updateLoan({ id: loan.id, payload: { securedByAccountId: id } }));
    }
    expect(await securedBy({ loanId: loan.id })).toBeNull();
  });

  it("rejects an owner's asset for a member it is shared with at manage level", async () => {
    const asset = await createAsset();
    const recipient = await helpers.provisionSecondUserWithBaseCurrency();
    const invitation = await helpers.createShareInvitation({
      inviteeEmail: recipient.email,
      resourceType: RESOURCE_TYPES.account,
      resourceId: asset.id,
      permission: SHARE_PERMISSIONS.manage,
      raw: true,
    });

    await helpers.asUser({
      cookies: recipient.cookies,
      fn: async () => {
        await helpers.acceptShareInvitation({ token: invitation.token, raw: true });
        expect((await helpers.getAccounts()).some((account) => account.id === asset.id)).toBe(true);

        const loan = await createLoan();
        expectRejected(await helpers.updateLoan({ id: loan.id, payload: { securedByAccountId: asset.id } }));
      },
    });
  });

  it('keeps the link when the asset is archived and accepts an edit that sends it again', async () => {
    const asset = await createAsset();
    const loan = await createLoan({ securedByAccountId: asset.id });

    await helpers.updateAccount({ id: asset.id, payload: { status: ACCOUNT_STATUSES.archived }, raw: true });

    const res = await helpers.updateLoan({
      id: loan.id,
      payload: { lenderName: 'Other bank', securedByAccountId: asset.id },
    });
    expect(res.statusCode).toBe(200);
    expect(await securedBy({ loanId: loan.id })).toBe(asset.id);
  });

  it('drops the link when the asset is deleted and keeps the loan', async () => {
    const asset = await createAsset();
    const loan = await createLoan({ securedByAccountId: asset.id });

    expect((await helpers.deleteAccount({ id: asset.id, raw: false })).statusCode).toBe(200);
    expect(await securedBy({ loanId: loan.id })).toBeNull();
  });

  it('drops the link when the vehicle is deleted and keeps the loan', async () => {
    const car = await createCar();
    const loan = await createLoan({ securedByAccountId: car.accountId });

    expect((await helpers.deleteVehicle({ id: car.id })).statusCode).toBe(200);
    expect(await securedBy({ loanId: loan.id })).toBeNull();
  });

  it('drops the link only when the category changes away from an asset', async () => {
    const asset = await createAsset();
    const otherAsset = await createAsset();
    const loan = await createLoan({ securedByAccountId: asset.id });
    const secondLoan = await createLoan({ securedByAccountId: asset.id });
    const otherLoan = await createLoan({ securedByAccountId: otherAsset.id });

    await helpers.updateAccount({ id: asset.id, payload: { name: 'Renamed flat' }, raw: true });
    expect(await securedBy({ loanId: loan.id })).toBe(asset.id);

    await helpers.updateAccount({
      id: asset.id,
      payload: { accountCategory: ACCOUNT_CATEGORIES.general },
      raw: true,
    });
    expect(await securedBy({ loanId: loan.id })).toBeNull();
    expect(await securedBy({ loanId: secondLoan.id })).toBeNull();
    expect(await securedBy({ loanId: otherLoan.id })).toBe(otherAsset.id);
  });

  describe('net-worth history', () => {
    const lastPoint = async () => {
      const { points } = await helpers.getNetWorthHistory({
        from: format(subDays(new Date(), 1), 'yyyy-MM-dd'),
        to: today(),
        granularity: 'weekly',
        splitRealAssets: true,
        raw: true,
      });
      return points.at(-1)!;
    };

    it('splits loans by their collateral and leaves every total alone', async () => {
      const asset = await createAsset();
      const car = await createCar();
      const mortgage = await createLoan({ initialBalance: 100_000 });
      const second = await createLoan({ initialBalance: 20_000 });
      const carLoan = await createLoan({ initialBalance: 5_000, originalPrincipal: 20_000 });
      await createLoan({ initialBalance: 1_000 });

      const before = await lastPoint();
      expect(before.loanSecuredBy).toEqual({ realAssets: 0, vehicles: 0 });

      await helpers.updateLoan({ id: mortgage.id, payload: { securedByAccountId: asset.id }, raw: true });
      await helpers.updateLoan({ id: second.id, payload: { securedByAccountId: asset.id }, raw: true });
      await helpers.updateLoan({ id: carLoan.id, payload: { securedByAccountId: car.accountId }, raw: true });

      const after = await lastPoint();
      expect(after).toEqual({ ...before, loanSecuredBy: { realAssets: -120_000, vehicles: -5_000 } });
      expect(after.liabilities.loan).toBe(-126_000);
    });

    it('counts a loan as unsecured while its collateral is excluded from stats', async () => {
      const asset = await createAsset();
      const car = await createCar();
      await createLoan({ initialBalance: 100_000, securedByAccountId: asset.id });
      await createLoan({ initialBalance: 5_000, originalPrincipal: 20_000, securedByAccountId: car.accountId });
      expect((await lastPoint()).loanSecuredBy).toEqual({ realAssets: -100_000, vehicles: -5_000 });

      await helpers.updateAccount({ id: asset.id, payload: { excludeFromStats: true }, raw: true });
      await helpers.updateAccount({ id: car.accountId, payload: { excludeFromStats: true }, raw: true });

      const point = await lastPoint();
      expect(point.assets.realAssets).toBe(0);
      expect(point.assets.vehicles).toBe(0);
      expect(point.loanSecuredBy).toEqual({ realAssets: 0, vehicles: 0 });
      expect(point.liabilities.loan).toBe(-105_000);
    });
  });
});
