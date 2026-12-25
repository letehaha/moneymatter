import {
  CATEGORIZATION_SOURCE,
  type OppositeLegDetails,
  PAYMENT_TYPES,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import Transactions from '@models/transactions.model';
import * as helpers from '@tests/helpers';
import { subDays } from 'date-fns';

const setup = async () => {
  const from = await helpers.createAccount({ raw: true });
  const to = await helpers.createAccount({ raw: true });
  const [fromCategory, toCategory] = await Promise.all(
    ['from', 'to'].map((name) => helpers.addCustomCategory({ name, color: '#00FF00', raw: true })),
  );
  const [fromTag, toTag] = await Promise.all(
    ['from', 'to'].map((name) => helpers.createTag({ payload: helpers.buildTagPayload({ name }), raw: true })),
  );
  const payee = await helpers.createPayee({ payload: { name: 'Savings bank' }, raw: true });
  return { from, to, fromCategory: fromCategory!, toCategory: toCategory!, fromTag: fromTag!, toTag: toTag!, payee };
};

const buildTransfer = ({ fromId, toId }: { fromId: RecordId; toId: RecordId }) =>
  helpers.buildTransactionPayload({
    accountId: fromId,
    amount: 100,
    transactionType: TRANSACTION_TYPES.expense,
    transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
    destinationAccountId: toId,
    destinationAmount: 100,
  });

const detailsOf = async ({ id }: { id: RecordId }) => {
  const tx = (await helpers.getTransactionById({ id, raw: true }))!;
  const { note, externalUrl, externalReference, location, paymentType, categoryId, payeeId, excludeFromStats } = tx;
  return {
    note,
    externalUrl,
    externalReference,
    location,
    paymentType,
    categoryId,
    payeeId,
    excludeFromStats,
    tagIds: (tx.tags ?? []).map((tag) => tag.id),
  };
};

const categorizationMetaOf = async ({ id }: { id: RecordId }) =>
  (await helpers.getTransactionById({ id, raw: true }))!.categorizationMeta;

const errorMessageOf = (response: unknown) =>
  helpers.extractResponse(response as helpers.CustomResponse<helpers.ErrorResponse>).message;

describe('oppositeLeg on the transaction write path', () => {
  it('stores each side its own details on create and edit, and mirrors only real changes without the field', async () => {
    const { from, to, fromCategory, toCategory, fromTag, toTag, payee } = await setup();

    const [base, opposite] = await helpers.createTransaction({
      payload: {
        ...buildTransfer({ fromId: from.id, toId: to.id }),
        note: 'from note',
        externalUrl: 'https://from.example',
        externalReference: 'from-1',
        location: { latitude: 1, longitude: 2 },
        paymentType: PAYMENT_TYPES.creditCard,
        categoryId: fromCategory.id,
        tagIds: [fromTag.id],
        excludeFromStats: true,
        oppositeLeg: {
          note: 'to note',
          externalReference: 'to-1',
          paymentType: PAYMENT_TYPES.cash,
          categoryId: toCategory.id,
          payeeId: payee.id,
          tagIds: [toTag.id],
        },
      },
      raw: true,
    });
    const fromDetails = {
      note: 'from note',
      externalUrl: 'https://from.example',
      externalReference: 'from-1',
      location: { latitude: 1, longitude: 2 },
      paymentType: PAYMENT_TYPES.creditCard,
      categoryId: fromCategory.id,
      payeeId: null,
      excludeFromStats: true,
      tagIds: [fromTag.id],
    };
    const toDetails = {
      note: 'to note',
      externalUrl: null,
      externalReference: 'to-1',
      location: null,
      paymentType: PAYMENT_TYPES.cash,
      categoryId: toCategory.id,
      payeeId: payee.id,
      excludeFromStats: false,
      tagIds: [toTag.id],
    };
    expect(await detailsOf({ id: base.id })).toEqual(fromDetails);
    expect(await detailsOf({ id: opposite!.id })).toEqual(toDetails);
    const toMeta = await categorizationMetaOf({ id: opposite!.id });
    expect(toMeta?.source).toBe(CATEGORIZATION_SOURCE.manual);

    // An empty object still stops the copy: only the edited side changes.
    await helpers.updateTransaction({
      id: base.id,
      payload: { note: 'from edited', excludeFromStats: false, oppositeLeg: {} },
      raw: true,
    });
    expect(await detailsOf({ id: base.id })).toEqual({ ...fromDetails, note: 'from edited', excludeFromStats: false });
    expect(await detailsOf({ id: opposite!.id })).toEqual(toDetails);
    expect(await categorizationMetaOf({ id: opposite!.id })).toEqual(toMeta);

    // The addressed side can be the income one, and null clears a value.
    await helpers.updateTransaction({
      id: opposite!.id,
      payload: {
        note: 'to edited',
        amount: 120,
        oppositeLeg: { note: null, externalUrl: null, location: null, categoryId: null, tagIds: [], payeeId: payee.id },
      },
      raw: true,
    });
    expect(await detailsOf({ id: opposite!.id })).toEqual({ ...toDetails, note: 'to edited' });

    // Resending the stored payee isn't a manual choice, so it leaves the lock alone.
    const isPayeeLocked = async () => (await Transactions.findByPk(base.id))!.payeeLocked;
    expect(await isPayeeLocked()).toBe(true);
    await Transactions.update({ payeeLocked: false }, { where: { id: base.id } });
    await helpers.updateTransaction({
      id: opposite!.id,
      payload: { oppositeLeg: { payeeId: payee.id } },
      raw: true,
    });
    expect(await isPayeeLocked()).toBe(false);
    expect(await detailsOf({ id: base.id })).toEqual({
      ...fromDetails,
      note: null,
      externalUrl: null,
      location: null,
      categoryId: null,
      payeeId: payee.id,
      excludeFromStats: false,
      tagIds: [],
    });
    expect((await helpers.getTransactionById({ id: base.id, raw: true }))?.amount).toBe(120);

    // Clients that don't know the field keep both sides the same.
    await helpers.updateTransaction({
      id: base.id,
      payload: { note: 'both', paymentType: PAYMENT_TYPES.cash, categoryId: fromCategory.id, excludeFromStats: true },
      raw: true,
    });
    for (const id of [base.id, opposite!.id]) {
      expect(await detailsOf({ id })).toMatchObject({
        note: 'both',
        paymentType: PAYMENT_TYPES.cash,
        categoryId: fromCategory.id,
        excludeFromStats: true,
      });
    }

    // Shipped iOS builds resend the stored note, `null` when empty, and payment type on every save.
    const stored = {
      paymentType: PAYMENT_TYPES.creditCard,
      location: { latitude: 5, longitude: 6 },
      categoryId: fromCategory.id,
    };
    const ownToDetails = { note: 'to', paymentType: PAYMENT_TYPES.cash, location: null, categoryId: toCategory.id };
    await helpers.updateTransaction({
      id: base.id,
      payload: { ...stored, note: 'from', oppositeLeg: { note: 'to', categoryId: toCategory.id } },
      raw: true,
    });
    const resend = async ({ note, daysAgo }: { note: string | null; daysAgo: number }) => {
      const time = subDays(new Date(), daysAgo).toISOString();
      await helpers.updateTransaction({ id: base.id, payload: { ...stored, note, time }, raw: true });
      const other = (await helpers.getTransactionById({ id: opposite!.id, raw: true }))!;
      expect(new Date(other.time).toISOString()).toBe(time);
      return detailsOf({ id: opposite!.id });
    };
    expect(await resend({ note: 'from', daysAgo: 3 })).toMatchObject(ownToDetails);
    await helpers.updateTransaction({ id: base.id, payload: { note: '', oppositeLeg: {} }, raw: true });
    expect(await resend({ note: null, daysAgo: 4 })).toMatchObject(ownToDetails);
    expect(await resend({ note: 'changed', daysAgo: 5 })).toMatchObject({ ...ownToDetails, note: 'changed' });

    const categoriesOf = () =>
      Promise.all([base.id, opposite!.id].map(async (id) => (await detailsOf({ id })).categoryId));
    await helpers.updateTransaction({ id: base.id, payload: { categoryId: null, oppositeLeg: {} }, raw: true });
    expect(await categoriesOf()).toEqual([null, toCategory.id]);
    await helpers.updateTransaction({ id: base.id, payload: { categoryId: fromCategory.id }, raw: true });
    expect(await categoriesOf()).toEqual([fromCategory.id, fromCategory.id]);
    await helpers.updateTransaction({ id: base.id, payload: { categoryId: null }, raw: true });
    expect(await categoriesOf()).toEqual([null, null]);
  }, 60_000);

  it('covers a row that becomes a transfer and a loan payment, and refuses what it cannot write', async () => {
    const { from, to, fromCategory, toCategory, toTag } = await setup();

    const [expense] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: from.id,
          amount: 50,
          transactionType: TRANSACTION_TYPES.expense,
        }),
        note: 'from note',
      },
      raw: true,
    });
    const [, created] = await helpers.updateTransaction({
      id: expense.id,
      payload: {
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        destinationAccountId: to.id,
        destinationAmount: 50,
        oppositeLeg: { note: 'to note', categoryId: toCategory.id, tagIds: [toTag.id] },
      },
      raw: true,
    });
    expect((await detailsOf({ id: expense.id })).note).toBe('from note');
    expect(await detailsOf({ id: created!.id })).toMatchObject({
      note: 'to note',
      categoryId: toCategory.id,
      tagIds: [toTag.id],
    });

    // An "Out of wallet" row gets its other side once a real account takes the place of the wallet.
    const createOutOfWallet = async ({ accountId, type }: { accountId: RecordId; type: TRANSACTION_TYPES }) => {
      const [tx] = await helpers.createTransaction({
        payload: {
          ...helpers.buildTransactionPayload({ accountId, amount: 30, transactionType: type }),
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
        },
        raw: true,
      });
      return tx;
    };
    const balancesOf = () =>
      Promise.all(
        [from.id, to.id].map(async (id) => Number((await helpers.getAccount({ id, raw: true })).currentBalance)),
      );
    const [fromBalance, toBalance] = await balancesOf();
    const outgoing = await createOutOfWallet({ accountId: from.id, type: TRANSACTION_TYPES.expense });
    const incoming = await createOutOfWallet({ accountId: to.id, type: TRANSACTION_TYPES.income });
    const bankIncoming = await createOutOfWallet({ accountId: to.id, type: TRANSACTION_TYPES.income });
    const toOtherAccount = {
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAmount: 30,
      oppositeLeg: { note: 'other side' },
    };
    const pairs = [
      { id: outgoing.id, payload: { ...toOtherAccount, destinationAccountId: to.id } },
      // The dialog saves the row the user owns as the "From" side.
      {
        id: incoming.id,
        payload: {
          ...toOtherAccount,
          transactionType: TRANSACTION_TYPES.expense,
          accountId: from.id,
          destinationAccountId: to.id,
        },
      },
      // A row the bank owns keeps its direction.
      { id: bankIncoming.id, payload: { ...toOtherAccount, destinationAccountId: from.id } },
    ];
    for (const { id, payload } of pairs) {
      const [base, opposite] = await helpers.updateTransaction({ id, payload, raw: true });
      expect(opposite).toMatchObject({
        note: 'other side',
        accountId: payload.destinationAccountId,
        amount: 30,
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        transferId: base.transferId,
      });
      expect(base.transferId).toBeTruthy();
      expect(opposite!.transactionType).not.toBe(base.transactionType);
    }
    expect(await balancesOf()).toEqual([fromBalance! - 90, toBalance! + 90]);

    const loan = await helpers.createLoan({ payload: helpers.buildCreateLoanPayload(), raw: true });
    const loanPayment = helpers.buildLoanPaymentPayload({ accountId: from.id, loanId: loan.id, amount: 10 });
    const [cashLeg, createdLoanLeg] = await helpers.createTransaction({
      payload: { ...loanPayment, oppositeLeg: { note: 'own note' } },
      raw: true,
    });
    const loanLeg = createdLoanLeg!;
    expect(cashLeg.categoryId).toBeTruthy();
    expect(await detailsOf({ id: loanLeg.id })).toMatchObject({ note: 'own note', categoryId: cashLeg.categoryId });
    await helpers.updateTransaction({
      id: cashLeg.id,
      payload: { note: 'cash note', oppositeLeg: { note: 'loan note' } },
      raw: true,
    });
    expect((await detailsOf({ id: cashLeg.id })).note).toBe('cash note');
    expect(await detailsOf({ id: loanLeg.id })).toMatchObject({ note: 'loan note', categoryId: loanLeg.categoryId });

    for (const response of [
      await helpers.updateTransaction({ id: cashLeg.id, payload: { oppositeLeg: { categoryId: null } } }),
      await helpers.createTransaction({ payload: { ...loanPayment, oppositeLeg: { categoryId: null } } }),
    ]) {
      expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
      expect(errorMessageOf(response)).toBe(t({ key: 'transactions.categoryRequired', locale: 'en' }));
    }
    expect((await detailsOf({ id: loanLeg.id })).categoryId).toBe(loanLeg.categoryId);

    const plainPayload = helpers.buildTransactionPayload({
      accountId: from.id,
      amount: 10,
      transactionType: TRANSACTION_TYPES.expense,
    });
    const transferPayload = buildTransfer({ fromId: from.id, toId: to.id });
    const [plain] = await helpers.createTransaction({ payload: plainPayload, raw: true });
    const [income] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: to.id,
        amount: 10,
        transactionType: TRANSACTION_TYPES.income,
      }),
      raw: true,
    });
    const [transfer] = await helpers.createTransaction({ payload: transferPayload, raw: true });

    const refused = await Promise.all([
      helpers.createTransaction({ payload: { ...plainPayload, oppositeLeg: { note: 'x' } } }),
      helpers.createTransaction({
        payload: {
          ...plainPayload,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
          destinationTransactionId: income.id,
          oppositeLeg: { note: 'x' },
        },
      }),
      helpers.updateTransaction({ id: plain.id, payload: { oppositeLeg: { note: 'x' } } }),
      helpers.updateTransaction({
        id: plain.id,
        payload: {
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
          destinationTransactionId: income.id,
          oppositeLeg: { note: 'x' },
        },
      }),
      helpers.updateTransaction({ id: plain.id, payload: { categoryId: null } }),
      helpers.updateTransaction({ id: transfer.id, payload: { oppositeLeg: { tagIds: [generateRandomRecordId()] } } }),
      helpers.updateTransaction({
        id: transfer.id,
        payload: { oppositeLeg: { note: 'x', amount: 5 } as OppositeLegDetails },
      }),
    ]);
    expect(refused.map((response) => response.statusCode)).toEqual(refused.map(() => ERROR_CODES.ValidationError));

    for (const oppositeLeg of [{ categoryId: generateRandomRecordId() }, { payeeId: generateRandomRecordId() }]) {
      const response = await helpers.updateTransaction({
        id: transfer.id,
        payload: { categoryId: fromCategory.id, oppositeLeg },
      });
      expect(response.statusCode).toBe(ERROR_CODES.NotFoundError);
    }
    // A refused edit leaves both sides as they were.
    expect((await helpers.getTransactionById({ id: transfer.id, raw: true }))?.categoryId).toBe(transfer.categoryId);
  }, 60_000);
});
