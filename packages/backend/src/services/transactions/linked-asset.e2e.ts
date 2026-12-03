import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  type RecordId,
  RESOURCE_TYPES,
  SHARE_PERMISSIONS,
  TRANSACTIONS_WRITE_SCOPES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  VEHICLE_CLASS,
} from '@bt/shared/types';
import { VENTURE_CASH_FLOW_MODE, VENTURE_EVENT_TYPE } from '@bt/shared/types/venture';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { format, startOfDay, subDays } from 'date-fns';

const TODAY = format(new Date(), 'yyyy-MM-dd');

// principal 16000 + 8.5% entry fee: a linked venture initial investment must match it.
const AMOUNT = 17_360;

const createAsset = () =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({ accountCategory: ACCOUNT_CATEGORIES.asset, initialBalance: 300_000 }),
    raw: true,
  });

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

const createLoan = () =>
  helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({ currencyCode: global.BASE_CURRENCY.code }),
    raw: true,
  });

const createCash = () =>
  helpers.createAccount({ payload: helpers.buildAccountPayload({ initialBalance: 1000 }), raw: true });

type RowOverrides = Partial<Parameters<typeof helpers.buildTransactionPayload>[0]> & { accountId: RecordId };

const buildRow = (overrides: RowOverrides) => helpers.buildTransactionPayload({ amount: AMOUNT, ...overrides });

const createRow = async (overrides: RowOverrides) => {
  const [tx] = await helpers.createTransaction({ payload: buildRow(overrides), raw: true });
  return tx;
};

const createLinkedRow = async () => {
  const cash = await createCash();
  const asset = await createAsset();
  const tx = await createRow({ accountId: cash.id, linkedAssetId: asset.id });
  expect(tx.linkedAssetId).toBe(asset.id);
  return { cash, asset, tx };
};

const getRow = async ({ id }: { id: string }) => (await helpers.getTransactionById({ id, raw: true }))!;

const linkOf = async ({ id }: { id: string }) => (await getRow({ id })).linkedAssetId;

const listOf = async ({ assetId }: { assetId: string }) =>
  (await helpers.getTransactions({ linkedAssetId: assetId, raw: true })).map(({ id }) => id).toSorted();

const transferTo = ({ accountId }: { accountId: string }) => ({
  transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
  destinationAmount: AMOUNT,
  destinationAccountId: accountId as RecordId,
});

const expectRejected = ({
  res,
  key = 'transactions.linkedAssetInvalid',
}: {
  res: { statusCode: number };
  key?: string;
}) => {
  const { message } = helpers.extractResponse(res as helpers.CustomResponse<{ message: string }>);
  expect([res.statusCode, message]).toEqual([ERROR_CODES.ValidationError, t({ key })]);
};

const asRecipientOf = async ({ accountId }: { accountId: string }) => {
  const recipient = await helpers.provisionSecondUserWithBaseCurrency();
  const invitation = await helpers.createShareInvitation({
    inviteeEmail: recipient.email,
    resourceType: RESOURCE_TYPES.account,
    resourceId: accountId,
    permission: SHARE_PERMISSIONS.write,
    policy: { transactionsWriteScope: TRANSACTIONS_WRITE_SCOPES.all },
    raw: true,
  });
  const asRecipient = <T>(fn: () => Promise<T>) => helpers.asUser({ cookies: recipient.cookies, fn });
  await asRecipient(() => helpers.acceptShareInvitation({ token: invitation.token, raw: true }));
  return asRecipient;
};

describe('Transactions linked to an asset', () => {
  describe('linking', () => {
    it.each([
      { name: 'an asset', createTarget: async () => (await createAsset()).id },
      { name: 'a vehicle', createTarget: async () => (await createCar()).accountId },
    ])('links an income and an expense to $name on create and reads the link back', async ({ createTarget }) => {
      const cash = await createCash();
      const targetId = await createTarget();

      for (const transactionType of Object.values(TRANSACTION_TYPES)) {
        const tx = await createRow({ accountId: cash.id, transactionType, linkedAssetId: targetId });
        expect(tx.linkedAssetId).toBe(targetId);
        expect(await linkOf({ id: tx.id })).toBe(targetId);
        const [byIds] = await helpers.getTransactionsByIds({ ids: [tx.id], raw: true });
        expect(byIds!.linkedAssetId).toBe(targetId);
        const listed = (await helpers.getTransactions({ raw: true })).find(({ id }) => id === tx.id);
        expect(listed!.linkedAssetId).toBe(targetId);
      }
      expect((await createRow({ accountId: cash.id })).linkedAssetId).toBeNull();
      expect((await createRow({ accountId: cash.id, linkedAssetId: null })).linkedAssetId).toBeNull();
    });

    it('links on update, replaces the link, keeps it when omitted and unlinks with null', async () => {
      const cash = await createCash();
      const [asset, car] = [await createAsset(), await createCar()];
      const tx = await createRow({ accountId: cash.id });
      const update = async (payload: Parameters<typeof helpers.updateTransaction>[0]['payload']) => {
        const [updated] = await helpers.updateTransaction({ id: tx.id, payload, raw: true });
        expect(updated.linkedAssetId).toBe(await linkOf({ id: tx.id }));
        return updated.linkedAssetId;
      };

      expect(await update({ linkedAssetId: asset.id })).toBe(asset.id);
      expect(await update({ linkedAssetId: car.accountId })).toBe(car.accountId);
      expect(await update({ note: 'Roof repair', amount: 200 })).toBe(car.accountId);
      expect(await update({ linkedAssetId: null })).toBeNull();
    });

    it('accepts an edit that resends the link, also when the asset is archived', async () => {
      const { asset, tx } = await createLinkedRow();

      for (const status of [ACCOUNT_STATUSES.active, ACCOUNT_STATUSES.archived]) {
        await helpers.updateAccount({ id: asset.id, payload: { status }, raw: true });
        const res = await helpers.updateTransaction({
          id: tx.id,
          payload: { note: status, linkedAssetId: asset.id },
        });
        expect(res.statusCode).toBe(200);
        expect(await getRow({ id: tx.id })).toMatchObject({ note: status, linkedAssetId: asset.id });
      }
    });

    it.each([
      { name: 'a cash account', createTarget: async () => (await createCash()).id },
      { name: 'a loan account', createTarget: async () => (await createLoan()).id },
      { name: 'a vehicle id instead of its account id', createTarget: async () => (await createCar()).id },
      { name: 'an unknown id', createTarget: async () => generateRandomRecordId() },
      {
        name: "another user's asset",
        createTarget: async () =>
          (
            await helpers.asUser({
              cookies: (await helpers.provisionSecondUserWithBaseCurrency()).cookies,
              fn: createAsset,
            })
          ).id,
      },
    ])('rejects $name on create and on update', async ({ createTarget }) => {
      const { cash, asset, tx } = await createLinkedRow();
      const targetId = (await createTarget()) as RecordId;

      expectRejected({
        res: await helpers.createTransaction({ payload: buildRow({ accountId: cash.id, linkedAssetId: targetId }) }),
      });
      expectRejected({ res: await helpers.updateTransaction({ id: tx.id, payload: { linkedAssetId: targetId } }) });

      expect(await linkOf({ id: tx.id })).toBe(asset.id);
      expect(await helpers.getTransactions({ accountIds: [cash.id], raw: true })).toHaveLength(1);
    });
  });

  describe('transfers', () => {
    const NOT_ALLOWED = 'transactions.linkedAssetTransferNotAllowed';

    const natures: {
      nature: TRANSACTION_TRANSFER_NATURE;
      buildFields: () => Promise<Partial<ReturnType<typeof transferTo>>>;
    }[] = [
      {
        nature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        buildFields: async () => transferTo({ accountId: (await createCash()).id }),
      },
      { nature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet, buildFields: async () => ({}) },
      {
        nature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        buildFields: async () => transferTo({ accountId: (await createLoan()).id }),
      },
    ];

    it.each(natures)('rejects a link on a $nature', async ({ nature, buildFields }) => {
      const { cash, asset, tx: linked } = await createLinkedRow();
      const plain = await createRow({ accountId: cash.id });
      const payload = { ...(await buildFields()), transferNature: nature, linkedAssetId: asset.id };

      const responses = [
        await helpers.createTransaction({ payload: buildRow({ accountId: cash.id, ...payload }) }),
        await helpers.updateTransaction({ id: plain.id, payload }),
        await helpers.updateTransaction({ id: linked.id, payload }),
      ];
      for (const res of responses) expectRejected({ res, key: NOT_ALLOWED });

      expect(await getRow({ id: plain.id })).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        linkedAssetId: null,
      });
      expect(await getRow({ id: linked.id })).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        linkedAssetId: asset.id,
      });
      expect(await helpers.getTransactions({ accountIds: [cash.id], raw: true })).toHaveLength(2);

      const transfer = await createRow({ accountId: cash.id, ...payload, linkedAssetId: null });
      expectRejected({
        res: await helpers.updateTransaction({ id: transfer.id, payload: { linkedAssetId: asset.id } }),
        key: NOT_ALLOWED,
      });
      expect(await linkOf({ id: transfer.id })).toBeNull();
    });

    it.each(natures)('drops the link when an update turns the row into a $nature', async ({ nature, buildFields }) => {
      const { asset, tx } = await createLinkedRow();

      const [base, opposite] = await helpers.updateTransaction({
        id: tx.id,
        payload: { ...(await buildFields()), transferNature: nature },
        raw: true,
      });

      expect(base).toMatchObject({ transferNature: nature, linkedAssetId: null });
      if (opposite) expect(opposite.linkedAssetId).toBeNull();
      expect(await getRow({ id: tx.id })).toMatchObject({ transferNature: nature, linkedAssetId: null });
      expect(await listOf({ assetId: asset.id })).toEqual([]);
    });

    it.each(natures.filter(({ nature }) => nature !== TRANSACTION_TRANSFER_NATURE.transfer_to_loan))(
      'links a $nature that the same update turns into a plain expense',
      async ({ nature, buildFields }) => {
        const [cash, asset] = [await createCash(), await createAsset()];
        const [base, opposite] = await helpers.createTransaction({
          payload: buildRow({ accountId: cash.id, ...(await buildFields()), transferNature: nature }),
          raw: true,
        });
        expect(base).toMatchObject({ transferNature: nature, linkedAssetId: null });
        expect(Boolean(opposite)).toBe(nature === TRANSACTION_TRANSFER_NATURE.common_transfer);

        const [updated] = await helpers.updateTransaction({
          id: base.id,
          payload: { transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer, linkedAssetId: asset.id },
          raw: true,
        });

        const plainLinked = {
          transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
          transferId: null,
          linkedAssetId: asset.id,
        };
        expect(updated).toMatchObject(plainLinked);
        expect(await getRow({ id: base.id })).toMatchObject(plainLinked);
        if (opposite) {
          expect(await getRow({ id: opposite.id })).toMatchObject({ ...plainLinked, linkedAssetId: null });
        }
        expect(await listOf({ assetId: asset.id })).toEqual([base.id]);
      },
    );

    const linkingCases: {
      name: string;
      nature: TRANSACTION_TRANSFER_NATURE;
      link: (params: { id: RecordId }) => Promise<{ statusCode: number }>;
    }[] = [
      {
        name: 'an income as a transfer',
        nature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        link: async ({ id }) => {
          const income = await createRow({
            accountId: (await createCash()).id,
            transactionType: TRANSACTION_TYPES.income,
          });
          return helpers.linkTransactions({ payload: { ids: [[id, income.id]] } });
        },
      },
      {
        name: 'a loan as its payment',
        nature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        link: async ({ id }) => helpers.linkLoanPayments({ id: (await createLoan()).id, transactionIds: [id] }),
      },
      {
        name: 'a portfolio',
        nature: TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio,
        link: async ({ id }) =>
          helpers.linkTransactionToPortfolio({
            transactionId: id,
            payload: { portfolioId: (await helpers.createPortfolio({ raw: true })).id },
          }),
      },
      {
        name: 'a venture event',
        nature: TRANSACTION_TRANSFER_NATURE.transfer_to_venture,
        link: async ({ id }) => {
          const deal = await helpers.createVentureDeal({
            payload: helpers.buildVentureDealPayload({ currencyCode: global.BASE_CURRENCY.code }),
            raw: true,
          });
          return helpers.createVentureEvent({
            dealId: deal.id,
            payload: {
              type: VENTURE_EVENT_TYPE.initial_investment,
              eventDate: TODAY,
              cashFlowMode: VENTURE_CASH_FLOW_MODE.linked,
              transactionIds: [id],
            },
          });
        },
      },
    ];

    it.each(linkingCases)('drops the asset link when the row is linked to $name', async ({ nature, link }) => {
      const { asset, tx } = await createLinkedRow();

      expect((await link({ id: tx.id })).statusCode).toBe(200);

      expect(await getRow({ id: tx.id })).toMatchObject({ transferNature: nature, linkedAssetId: null });
      expect(await listOf({ assetId: asset.id })).toEqual([]);
    });

    it.each([
      {
        name: 'a portfolio',
        linkThenUnlink: async ({ id }: { id: RecordId }) => {
          const portfolio = await helpers.createPortfolio({ raw: true });
          const link = await helpers.linkTransactionToPortfolio({
            transactionId: id,
            payload: { portfolioId: portfolio.id },
          });
          expect(link.statusCode).toBe(200);
          expect((await helpers.unlinkTransactionFromPortfolio({ transactionId: id })).statusCode).toBe(204);
        },
      },
      {
        name: 'a venture event',
        linkThenUnlink: async ({ id }: { id: RecordId }) => {
          const deal = await helpers.createVentureDeal({
            payload: helpers.buildVentureDealPayload({ currencyCode: global.BASE_CURRENCY.code }),
            raw: true,
          });
          const event = await helpers.createVentureEvent({
            dealId: deal.id,
            payload: {
              type: VENTURE_EVENT_TYPE.initial_investment,
              eventDate: TODAY,
              cashFlowMode: VENTURE_CASH_FLOW_MODE.linked,
              transactionIds: [id],
            },
            raw: true,
          });
          expect((await helpers.deleteVentureEvent({ eventId: event.id })).statusCode).toBe(200);
        },
      },
    ])('restores the asset link and its flag when the row is unlinked from $name', async ({ linkThenUnlink }) => {
      const { asset, tx } = await createLinkedRow();
      await helpers.updateTransaction({ id: tx.id, payload: { excludeFromAssetTotals: true }, raw: true });

      await linkThenUnlink({ id: tx.id });

      expect(await getRow({ id: tx.id })).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        linkedAssetId: asset.id,
        excludeFromAssetTotals: true,
      });
    });

    it('drops the link of an income that is linked as the other side of a transfer', async () => {
      const [cash, otherCash, asset] = [await createCash(), await createCash(), await createAsset()];
      const income = await createRow({
        accountId: cash.id,
        transactionType: TRANSACTION_TYPES.income,
        linkedAssetId: asset.id,
      });
      expect(income.linkedAssetId).toBe(asset.id);
      const expense = await createRow({ accountId: otherCash.id });

      const [pair] = await helpers.linkTransactions({ payload: { ids: [[expense.id, income.id]] }, raw: true });

      expect(pair).toHaveLength(2);
      expect(await linkOf({ id: income.id })).toBeNull();
    });
  });

  it('keeps the link of the main row of a multi-account payment and drops it from its parts', async () => {
    const { cash, asset, tx: part } = await createLinkedRow();
    const [card, voucher] = [await createCash(), await createCash()];
    const main = await createRow({
      accountId: card.id,
      linkedAssetId: asset.id,
      paymentLegs: [{ accountId: voucher.id, amount: 30 }],
    });

    await helpers.updateTransaction({
      id: main.id,
      payload: { paymentLegs: [{ accountId: voucher.id, amount: 30 }, { transactionId: part.id }] },
      raw: true,
    });

    expect(await linkOf({ id: main.id })).toBe(asset.id);
    for (const accountId of [cash.id, voucher.id]) {
      const [leg] = await helpers.getTransactions({ accountIds: [accountId], raw: true });
      expect(leg).toMatchObject({ paymentParentId: main.id, linkedAssetId: null });
    }
    expect(await listOf({ assetId: asset.id })).toEqual([main.id]);
  });

  it('lets only the owner set, clear and list the links on a shared account', async () => {
    const { cash, asset, tx } = await createLinkedRow();
    const plain = await createRow({ accountId: cash.id });
    const asRecipient = await asRecipientOf({ accountId: cash.id });

    await asRecipient(async () => {
      const ownAsset = await createAsset();

      for (const linkedAssetId of [asset.id, ownAsset.id]) {
        expectRejected({ res: await helpers.updateTransaction({ id: plain.id, payload: { linkedAssetId } }) });
      }
      expectRejected({
        res: await helpers.createTransaction({ payload: buildRow({ accountId: cash.id, linkedAssetId: ownAsset.id }) }),
      });
      for (const linkedAssetId of [null, ownAsset.id]) {
        expectRejected({ res: await helpers.updateTransaction({ id: tx.id, payload: { linkedAssetId } }) });
      }

      for (const payload of [{ note: 'Roof' }, { note: 'Roof repair', linkedAssetId: asset.id }]) {
        expect((await helpers.updateTransaction({ id: tx.id, payload })).statusCode).toBe(200);
        expect(await getRow({ id: tx.id })).toMatchObject({ note: payload.note, linkedAssetId: asset.id });
      }

      const visible = await helpers.getTransactions({ accountIds: [cash.id], raw: true });
      expect(visible.map(({ id }) => id).toSorted()).toEqual([tx.id, plain.id].toSorted());
      expect(await listOf({ assetId: asset.id })).toEqual([]);
      expect(await listOf({ assetId: ownAsset.id })).toEqual([]);
    });

    expect(await linkOf({ id: plain.id })).toBeNull();
    expect(await listOf({ assetId: asset.id })).toEqual([tx.id]);
  });

  it("rejects moving a linked row onto another user's account shared with the owner and keeps its link", async () => {
    const { cash, asset, tx } = await createLinkedRow();
    const stranger = await helpers.provisionSecondUserWithBaseCurrency();
    const { foreignId, token } = await helpers.asUser({
      cookies: stranger.cookies,
      fn: async () => {
        const foreign = await createCash();
        const invitation = await helpers.createShareInvitation({
          inviteeEmail: 'test1@test.local',
          resourceType: RESOURCE_TYPES.account,
          resourceId: foreign.id,
          permission: SHARE_PERMISSIONS.write,
          policy: { transactionsWriteScope: TRANSACTIONS_WRITE_SCOPES.all },
          raw: true,
        });
        return { foreignId: foreign.id, token: invitation.token };
      },
    });
    expect((await helpers.acceptShareInvitation({ token, raw: false })).statusCode).toBe(200);
    expect((await helpers.getAccounts()).map(({ id }) => id)).toContain(foreignId);

    const res = await helpers.updateTransaction({ id: tx.id, payload: { accountId: foreignId } });

    expect([ERROR_CODES.NotFoundError, ERROR_CODES.ValidationError]).toContain(res.statusCode);
    expect(await getRow({ id: tx.id })).toMatchObject({ accountId: cash.id, linkedAssetId: asset.id });
    expect(await listOf({ assetId: asset.id })).toEqual([tx.id]);
  });

  describe('GET /transactions?linkedAssetId', () => {
    it('returns only the rows of that asset or vehicle, planned ones included', async () => {
      const cash = await createCash();
      const otherCash = await createCash();
      const [asset, otherAsset, car] = [await createAsset(), await createAsset(), await createCar()];
      const expense = await createRow({ accountId: cash.id, linkedAssetId: asset.id });
      const rent = await createRow({
        accountId: otherCash.id,
        transactionType: TRANSACTION_TYPES.income,
        linkedAssetId: asset.id,
      });
      const fuel = await createRow({ accountId: cash.id, linkedAssetId: car.accountId });
      await createRow({ accountId: cash.id });
      const planned = await createRow({ accountId: cash.id, amount: 555, linkedAssetId: asset.id, isPlanned: true });

      expect(await listOf({ assetId: asset.id })).toEqual([expense.id, rent.id, planned.id].toSorted());
      expect(await listOf({ assetId: car.accountId })).toEqual([fuel.id]);
      expect(await listOf({ assetId: otherAsset.id })).toEqual([]);
    });

    it("returns an empty list for another user's asset and for an unknown one", async () => {
      const { asset, tx } = await createLinkedRow();
      const stranger = await helpers.provisionSecondUserWithBaseCurrency();

      expect(await helpers.asUser({ cookies: stranger.cookies, fn: () => listOf({ assetId: asset.id }) })).toEqual([]);
      expect(await listOf({ assetId: generateRandomRecordId() })).toEqual([]);
      expect(await listOf({ assetId: asset.id })).toEqual([tx.id]);
    });
  });

  it('never moves the value, balance or history of the asset or vehicle', async () => {
    const cash = await createCash();
    const [asset, car] = [await createAsset(), await createCar()];
    const state = async ({ accountId }: { accountId: string }) => {
      const { currentBalance } = await helpers.getAccount({ id: accountId, raw: true });
      const rows = await helpers.getTransactions({ accountIds: [accountId], raw: true });
      const history = await helpers.getBalanceHistory({ accountId, raw: true });
      return {
        balance: currentBalance,
        rows: rows.map(({ id, amount, time }) => ({ id, amount, time })),
        history: history.map((entry) => [helpers.dateKey({ date: entry.date }), entry.amount]),
      };
    };

    for (const accountId of [asset.id, car.accountId]) {
      const before = await state({ accountId });

      const tx = await createRow({ accountId: cash.id, linkedAssetId: accountId });
      expect(await state({ accountId })).toEqual(before);

      await helpers.updateTransaction({
        id: tx.id,
        payload: { amount: 500, time: startOfDay(subDays(new Date(), 10)).toISOString() },
        raw: true,
      });
      expect(await state({ accountId })).toEqual(before);

      expect((await helpers.deleteTransaction({ id: tx.id })).statusCode).toBe(200);
      expect(await listOf({ assetId: accountId })).toEqual([]);
      expect(await state({ accountId })).toEqual(before);

      await helpers.restoreTrash({ transactionIds: [tx.id], raw: true });
      expect(await linkOf({ id: tx.id })).toBe(accountId);
      expect(await state({ accountId })).toEqual(before);

      await helpers.deleteTransaction({ id: tx.id });
      expect((await helpers.deleteTrash({ transactionIds: [tx.id], raw: true })).deletedIds).toEqual([tx.id]);
      expect(await state({ accountId })).toEqual(before);
    }
  });

  it('counts a linked expense in spending until it is excluded from stats', async () => {
    const [cash, asset] = [await createCash(), await createAsset()];
    const spending = () => helpers.getExpensesAmountForPeriod({ raw: true });
    const tx = await createRow({ accountId: cash.id, amount: 100 });
    expect(await spending()).toBe(100);

    await helpers.updateTransaction({ id: tx.id, payload: { linkedAssetId: asset.id }, raw: true });
    expect(await getRow({ id: tx.id })).toMatchObject({ linkedAssetId: asset.id, excludeFromStats: false });
    expect(await spending()).toBe(100);

    const linkedOnCreate = await createRow({ accountId: cash.id, amount: 40, linkedAssetId: asset.id });
    expect(linkedOnCreate.excludeFromStats).toBe(false);
    expect(await spending()).toBe(140);

    await helpers.updateTransaction({ id: tx.id, payload: { excludeFromStats: true }, raw: true });
    expect(await getRow({ id: tx.id })).toMatchObject({ linkedAssetId: asset.id, excludeFromStats: true });
    expect(await spending()).toBe(40);
  });

  it.each([
    {
      name: 'asset',
      create: async () => {
        const { id } = await createAsset();
        return { accountId: id, remove: () => helpers.deleteAccount({ id, raw: false }) };
      },
    },
    {
      name: 'vehicle',
      create: async () => {
        const { id, accountId } = await createCar();
        return { accountId, remove: (): Promise<{ statusCode: number }> => helpers.deleteVehicle({ id }) };
      },
    },
  ])('clears the link and keeps the transaction when the $name is deleted', async ({ create }) => {
    const cash = await createCash();
    const { accountId, remove } = await create();
    const tx = await createRow({ accountId: cash.id, linkedAssetId: accountId });
    const trashed = await createRow({ accountId: cash.id, linkedAssetId: accountId });
    expect([tx.linkedAssetId, trashed.linkedAssetId]).toEqual([accountId, accountId]);
    await helpers.deleteTransaction({ id: trashed.id });

    expect((await remove()).statusCode).toBe(200);
    await helpers.restoreTrash({ transactionIds: [trashed.id], raw: true });

    for (const { id } of [tx, trashed]) {
      expect(await getRow({ id })).toMatchObject({ id, amount: AMOUNT, linkedAssetId: null });
    }
    expect((await helpers.getAccount({ id: cash.id, raw: true })).currentBalance).toBe(1000 - 2 * AMOUNT);
  });

  it('keeps the link of a planned row when it becomes real', async () => {
    const [cash, asset] = [await createCash(), await createAsset()];
    const planned = await createRow({ accountId: cash.id, linkedAssetId: asset.id, isPlanned: true });
    expect(planned).toMatchObject({ isPlanned: true, linkedAssetId: asset.id });

    await helpers.updateTransaction({ id: planned.id, payload: { isPlanned: false }, raw: true });

    expect(await getRow({ id: planned.id })).toMatchObject({ isPlanned: false, linkedAssetId: asset.id });
  });

  it('keeps the link when the row is split', async () => {
    const { asset, tx } = await createLinkedRow();
    const category = (await helpers.getCategoriesList()).find(({ id }) => id !== tx.categoryId)!;

    await helpers.updateTransaction({
      id: tx.id,
      payload: { splits: [{ categoryId: category.id, amount: 100 }] },
      raw: true,
    });

    const row = await getRow({ id: tx.id });
    expect(row.splits).toHaveLength(1);
    expect(row.linkedAssetId).toBe(asset.id);
    expect(await listOf({ assetId: asset.id })).toEqual([tx.id]);
  });

  it('does not link the refund of a linked expense', async () => {
    const { cash, asset, tx } = await createLinkedRow();

    const refund = await createRow({
      accountId: cash.id,
      transactionType: TRANSACTION_TYPES.income,
      refundForTxId: tx.id,
    });

    expect(await getRow({ id: refund.id })).toMatchObject({ refundLinked: true, linkedAssetId: null });
    expect(await getRow({ id: tx.id })).toMatchObject({ refundLinked: true, linkedAssetId: asset.id });
  });
});

describe('excludeFromAssetTotals', () => {
  const flagOf = async ({ id }: { id: string }) => (await getRow({ id })).excludeFromAssetTotals;
  const setFlag = ({ id, value }: { id: RecordId; value: boolean }) =>
    helpers.updateTransaction({ id, payload: { excludeFromAssetTotals: value }, raw: false });

  it('sets and clears the flag on a linked row', async () => {
    const { tx } = await createLinkedRow();
    expect(tx.excludeFromAssetTotals).toBe(false);

    expect((await setFlag({ id: tx.id, value: true })).statusCode).toBe(200);
    expect(await flagOf({ id: tx.id })).toBe(true);

    await helpers.updateTransaction({ id: tx.id, payload: { note: 'kept' }, raw: true });
    expect(await flagOf({ id: tx.id })).toBe(true);

    expect((await setFlag({ id: tx.id, value: false })).statusCode).toBe(200);
    expect(await flagOf({ id: tx.id })).toBe(false);
  });

  it('rejects the flag on a row without a link, also when the same edit unlinks it', async () => {
    const { cash, tx } = await createLinkedRow();
    const unlinked = await createRow({ accountId: cash.id });

    expectRejected({
      res: await setFlag({ id: unlinked.id, value: true }),
      key: 'transactions.assetTotalsFlagNeedsLink',
    });
    expectRejected({
      res: await helpers.updateTransaction({
        id: tx.id,
        payload: { linkedAssetId: null, excludeFromAssetTotals: true },
      }),
      key: 'transactions.assetTotalsFlagNeedsLink',
    });
    expect(await flagOf({ id: unlinked.id })).toBe(false);
  });

  it('resets the flag when the link moves to another asset or is removed', async () => {
    const { cash, tx } = await createLinkedRow();
    const other = await createAsset();

    await setFlag({ id: tx.id, value: true });
    await helpers.updateTransaction({ id: tx.id, payload: { linkedAssetId: other.id }, raw: true });
    expect(await getRow({ id: tx.id })).toMatchObject({ linkedAssetId: other.id, excludeFromAssetTotals: false });

    await setFlag({ id: tx.id, value: true });
    await helpers.updateTransaction({ id: tx.id, payload: { linkedAssetId: null }, raw: true });
    expect(await getRow({ id: tx.id })).toMatchObject({ linkedAssetId: null, excludeFromAssetTotals: false });

    const resent = await createRow({ accountId: cash.id, linkedAssetId: other.id });
    await setFlag({ id: resent.id, value: true });
    await helpers.updateTransaction({ id: resent.id, payload: { linkedAssetId: other.id }, raw: true });
    expect(await flagOf({ id: resent.id })).toBe(true);
  });

  it('keeps the flag sent together with a new link', async () => {
    const { cash, tx } = await createLinkedRow();
    const plain = await createRow({ accountId: cash.id });
    const other = await createAsset();

    for (const { id } of [tx, plain]) {
      const res = await helpers.updateTransaction({
        id,
        payload: { linkedAssetId: other.id, excludeFromAssetTotals: true },
      });
      expect(res.statusCode).toBe(200);
      expect(await getRow({ id })).toMatchObject({ linkedAssetId: other.id, excludeFromAssetTotals: true });
    }
  });

  it('resets the flag when the row becomes a transfer or its asset is deleted', async () => {
    const { cash, asset, tx } = await createLinkedRow();
    const target = await createCash();
    await setFlag({ id: tx.id, value: true });

    await helpers.updateTransaction({ id: tx.id, payload: transferTo({ accountId: target.id }), raw: true });
    expect(await getRow({ id: tx.id })).toMatchObject({ linkedAssetId: null, excludeFromAssetTotals: false });

    const kept = await createRow({ accountId: cash.id, linkedAssetId: asset.id });
    await setFlag({ id: kept.id, value: true });
    expect((await helpers.deleteAccount({ id: asset.id, raw: false })).statusCode).toBe(200);
    expect(await getRow({ id: kept.id })).toMatchObject({ linkedAssetId: null, excludeFromAssetTotals: false });
  });

  it("refuses the flag to a recipient on the owner's shared account", async () => {
    const { cash, tx } = await createLinkedRow();
    const asRecipient = await asRecipientOf({ accountId: cash.id });

    expectRejected({ res: await asRecipient(() => setFlag({ id: tx.id, value: true })) });
    expect(await flagOf({ id: tx.id })).toBe(false);
  });
});
