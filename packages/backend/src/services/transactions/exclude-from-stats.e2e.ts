import { API_RESPONSE_STATUS, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import type { TransactionApiResponse } from '@root/serializers/transactions.serializer';
import * as helpers from '@tests/helpers';

/**
 * The reporting opt-out travels the whole write path: create with the flag, read it back, clear
 * it with an update. It must never change what the ledger holds — only what the reports count.
 */
const createTx = async ({ excludeFromStats }: { excludeFromStats?: boolean }) => {
  const account = await helpers.createAccount({ raw: true });

  return helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({
        accountId: account.id,
        amount: 100,
        transactionType: TRANSACTION_TYPES.expense,
      }),
      ...(excludeFromStats === undefined ? {} : { excludeFromStats }),
    },
    raw: true,
  });
};

const flagsOf = async ({ ids }: { ids: string[] }) =>
  Promise.all(ids.map(async (id) => (await helpers.getTransactionById({ id, raw: true }))?.excludeFromStats));

describe('excludeFromStats on the transaction write path', () => {
  it('persists the flag on create and leaves it off when the caller omits it', async () => {
    const [flagged] = await createTx({ excludeFromStats: true });
    const [plain] = await createTx({});

    expect(flagged.excludeFromStats).toBe(true);
    expect(plain.excludeFromStats).toBe(false);
  }, 30_000);

  it('PUT /transactions/:id clears and re-sets the flag, and the response carries it', async () => {
    const [tx] = await createTx({ excludeFromStats: true });

    const cleared = await helpers.makeRequest<TransactionApiResponse[]>({
      method: 'put',
      url: `/transactions/${tx.id}`,
      payload: { excludeFromStats: false },
    });

    expect(cleared.statusCode).toBe(200);
    expect(cleared.body).toMatchObject({ status: API_RESPONSE_STATUS.success });
    expect(cleared.body.response[0]!.excludeFromStats).toBe(false);

    const readBack = await helpers.getTransactionById({ id: tx.id, raw: true });
    expect(readBack?.excludeFromStats).toBe(false);

    const reFlagged = await helpers.makeRequest({
      method: 'put',
      url: `/transactions/${tx.id}`,
      payload: { excludeFromStats: true },
    });

    expect(reFlagged.statusCode).toBe(200);
    expect((await helpers.getTransactionById({ id: tx.id, raw: true }))?.excludeFromStats).toBe(true);
  }, 30_000);

  it('leaves the flag alone when an update does not mention it', async () => {
    const [tx] = await createTx({ excludeFromStats: true });

    const updated = await helpers.makeRequest({
      method: 'put',
      url: `/transactions/${tx.id}`,
      payload: { note: 'A note' },
    });

    expect(updated.statusCode).toBe(200);
    expect((await helpers.getTransactionById({ id: tx.id, raw: true }))?.excludeFromStats).toBe(true);
  }, 30_000);

  it('copies the flag onto the other leg of a transfer, except when linking existing rows', async () => {
    const account = await helpers.createAccount({ raw: true });
    const destination = await helpers.createAccount({ raw: true });

    const [base, opposite] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
          destinationAccountId: destination.id,
          destinationAmount: 100,
        }),
        excludeFromStats: true,
      },
      raw: true,
    });
    const ids = [base.id, opposite!.id];

    expect([base.excludeFromStats, opposite!.excludeFromStats]).toEqual([true, true]);

    await helpers.updateTransaction({ id: base.id, payload: { excludeFromStats: false }, raw: true });
    expect(await flagsOf({ ids })).toEqual([false, false]);

    await helpers.updateTransaction({ id: opposite!.id, payload: { excludeFromStats: true }, raw: true });
    expect(await flagsOf({ ids })).toEqual([true, true]);

    const noteEdit = await helpers.updateTransaction({ id: base.id, payload: { note: 'Card payment' } });
    expect(noteEdit.statusCode).toBe(200);
    expect(await flagsOf({ ids })).toEqual([true, true]);

    const bulk = await helpers.bulkUpdateTransactions({
      payload: { transactionIds: [base.id], excludeFromStats: false },
      raw: true,
    });
    expect(bulk.updatedIds).toEqual([base.id]);
    expect(await flagsOf({ ids })).toEqual([false, false]);

    const [flaggedIncome] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: destination.id,
          amount: 40,
          transactionType: TRANSACTION_TYPES.income,
        }),
        excludeFromStats: true,
      },
      raw: true,
    });
    const [plainExpense] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        amount: 40,
        transactionType: TRANSACTION_TYPES.expense,
      }),
      raw: true,
    });

    await helpers.linkTransactions({ payload: { ids: [[plainExpense.id, flaggedIncome.id]] }, raw: true });
    expect(await flagsOf({ ids: [plainExpense.id, flaggedIncome.id] })).toEqual([false, true]);

    const loan = await helpers.createLoan({ payload: helpers.buildCreateLoanPayload(), raw: true });
    const { cashLeg, loanLeg } = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 10 });
    const paymentIds = [cashLeg.id, loanLeg.id];

    await helpers.bulkUpdateTransactions({
      payload: { transactionIds: [loanLeg.id], excludeFromStats: true },
      raw: true,
    });
    expect(await flagsOf({ ids: paymentIds })).toEqual([true, true]);

    await helpers.updateTransaction({ id: cashLeg.id, payload: { excludeFromStats: false }, raw: true });
    expect(await flagsOf({ ids: paymentIds })).toEqual([false, false]);

    const [toConvert] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        amount: 25,
        transactionType: TRANSACTION_TYPES.expense,
      }),
      raw: true,
    });

    await helpers.bulkUpdateTransactions({
      payload: {
        transactionIds: [toConvert.id],
        excludeFromStats: true,
        transfer: { kind: 'account', accountId: destination.id },
      },
      raw: true,
    });
    const { transferId } = (await helpers.getTransactionById({ id: toConvert.id, raw: true }))!;
    const convertedLegs = await helpers.getTransactionsByTransferId({ transferId: transferId!, raw: true });
    expect(convertedLegs.map((leg) => leg.excludeFromStats)).toEqual([true, true]);
  }, 30_000);

  it('copies the flag from the main row onto its payment legs', async () => {
    const card = await helpers.createAccount({ raw: true });
    const voucher = await helpers.createAccount({ raw: true });
    const [main] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: card.id,
        amount: 70,
        transactionType: TRANSACTION_TYPES.expense,
        paymentLegs: [{ accountId: voucher.id, amount: 30 }],
      }),
      raw: true,
    });
    const [leg] = (await helpers.getTransactions({ accountIds: [voucher.id], raw: true })).filter(
      (tx) => tx.paymentParentId,
    );
    const legFlag = async () => (await helpers.getTransactionById({ id: leg!.id, raw: true }))?.excludeFromStats;

    expect(await legFlag()).toBe(false);

    await helpers.updateTransaction({ id: main.id, payload: { excludeFromStats: true } });
    expect(await legFlag()).toBe(true);

    await helpers.updateTransaction({ id: main.id, payload: { excludeFromStats: false } });
    expect(await legFlag()).toBe(false);
  }, 30_000);
});
