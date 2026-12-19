import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  type BulkTransferTarget,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import { subDays } from 'date-fns';

const createTx = async (params: Parameters<typeof helpers.buildTransactionPayload>[0]) => {
  const [tx] = await helpers.createTransaction({ payload: helpers.buildTransactionPayload(params), raw: true });
  return tx!;
};

const balanceOf = async ({ id }: { id: string }) => (await helpers.getAccount({ id, raw: true })).currentBalance;

const listTransactions = async () => (await helpers.getTransactions({ raw: true }))!;

describe('Bulk transfer marking', () => {
  it('converts eligible rows with the other bulk fields applied, and skips the rest', async () => {
    const source = await helpers.createAccount({ raw: true });
    const destination = await helpers.createAccount({ raw: true });
    const { account: foreign } = await helpers.createAccountWithNewCurrency({ currency: 'EUR' });
    const category = await helpers.addCustomCategory({ name: 'Savings', color: '#FF0000', raw: true });
    const tag = await helpers.createTag({ payload: helpers.buildTagPayload(), raw: true });
    const payee = await helpers.createPayee({ payload: { name: 'My bank' }, raw: true });

    const time = subDays(new Date(), 10).toISOString();
    const expense = await createTx({ accountId: source.id, amount: 100, time });
    const income = await createTx({
      accountId: source.id,
      amount: 30,
      time,
      transactionType: TRANSACTION_TYPES.income,
    });

    const purchase = await createTx({ accountId: source.id, amount: 50 });
    const refund = await createTx({
      accountId: source.id,
      amount: 50,
      transactionType: TRANSACTION_TYPES.income,
    });
    await helpers.createSingleRefund({ originalTxId: purchase.id, refundTxId: refund.id }, true);
    const [planned] = await helpers.createPlannedTransaction({
      payload: { accountId: source.id, amount: 10 },
      raw: true,
    });
    const split = await createTx({
      accountId: source.id,
      amount: 40,
      splits: [{ categoryId: category.id, amount: 15 }],
    });
    const payment = await createTx({
      accountId: source.id,
      amount: 60,
      paymentLegs: [{ accountId: destination.id, amount: 20 }],
    });
    const existingTransfer = await createTx({
      accountId: source.id,
      amount: 70,
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAccountId: destination.id,
      destinationAmount: 70,
    });
    const onDestination = await createTx({ accountId: destination.id, amount: 5 });
    const foreignExpense = await createTx({ accountId: foreign.id, amount: 5 });
    const zero = await createTx({ accountId: source.id, amount: 5 });
    await helpers.updateTransaction({ id: zero.id, payload: { amount: 0 }, raw: true });
    const skipped = [purchase, refund, planned!, split, payment, existingTransfer, onDestination, foreignExpense, zero];

    const paymentLegId = (await listTransactions())
      .find((tx) => tx.id === payment.id)!
      .paymentParts!.find((part) => part.accountId === destination.id)!.transactionId;
    const transactionIds = [...[expense, income, ...skipped].map((tx) => tx.id), paymentLegId];
    const transfer: BulkTransferTarget = { kind: 'account', accountId: destination.id };
    const sourceBefore = await balanceOf(source);
    const destinationBefore = await balanceOf(destination);
    const countBefore = (await listTransactions()).length;

    expect(await helpers.previewBulkTransfer({ payload: { transactionIds, transfer }, raw: true })).toEqual({
      convertibleCount: 2,
    });
    // Out of wallet also takes rows on any account, in any currency, and zero amounts.
    expect(
      await helpers.previewBulkTransfer({
        payload: { transactionIds, transfer: { kind: 'out_of_wallet' } },
        raw: true,
      }),
    ).toEqual({ convertibleCount: 5 });
    expect((await listTransactions()).length).toBe(countBefore);
    expect(
      await helpers.previewBulkTransfer({
        payload: { selection: { filters: { accountIds: [source.id] }, excludedIds: [income.id] }, transfer },
        raw: true,
      }),
    ).toEqual({ convertibleCount: 1 });

    const combined = await helpers.bulkUpdateTransactions({
      payload: {
        transactionIds,
        categoryId: category.id,
        note: 'to savings',
        tagIds: [tag.id],
        payeeId: payee.id,
        transfer,
      },
      raw: true,
    });
    expect(combined.transferredCount).toBe(2);

    const after = await listTransactions();
    const byId = new Map(after.map((tx) => [tx.id, tx]));
    expect(after.length).toBe(countBefore + 2);

    for (const base of [expense, income]) {
      const converted = byId.get(base.id)!;
      expect(converted).toMatchObject({
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        transactionType: base.transactionType,
        accountId: source.id,
        amount: base.amount,
        categoryId: category.id,
        note: 'to savings',
        payeeId: payee.id,
      });
      expect(converted.tags?.map((item) => item.id)).toEqual([tag.id]);

      const opposite = after.find((tx) => tx.transferId === converted.transferId && tx.id !== converted.id);
      expect(opposite).toMatchObject({
        accountId: destination.id,
        transactionType:
          base.transactionType === TRANSACTION_TYPES.expense ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense,
        amount: base.amount,
        categoryId: category.id,
        note: 'to savings',
      });
      expect(new Date(opposite!.time).toISOString()).toBe(time);
    }

    for (const tx of skipped) {
      expect({ id: tx.id, nature: byId.get(tx.id)?.transferNature }).toEqual({ id: tx.id, nature: tx.transferNature });
    }
    expect(byId.get(foreignExpense.id)).toMatchObject({ categoryId: category.id, note: 'to savings' });

    expect(await balanceOf(source)).toBe(sourceBefore);
    expect(await balanceOf(destination)).toBe(Number(destinationBefore) + 100 - 30);

    expect(await helpers.previewBulkTransfer({ payload: { transactionIds, transfer }, raw: true })).toEqual({
      convertibleCount: 0,
    });
    const nothingLeft = await helpers.bulkUpdateTransactions({ payload: { transactionIds, transfer } });
    expect(nothingLeft.statusCode).toBe(ERROR_CODES.ValidationError);

    // Outside the base currency, both sides are worth the same.
    const foreignSavings = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ currencyCode: 'EUR', initialBalance: 0 }),
      raw: true,
    });
    await helpers.bulkUpdateTransactions({
      payload: { transactionIds: [foreignExpense.id], transfer: { kind: 'account', accountId: foreignSavings.id } },
      raw: true,
    });
    expect(await balanceOf(foreignSavings)).toBe(5);
    const [foreignOpposite] = await helpers.getTransactions({ accountIds: [foreignSavings.id], raw: true });
    expect(foreignOpposite!.refAmount).toBe(foreignExpense.refAmount);
  });

  it('rejects unusable destinations, marks rows as out of wallet and links rows to a portfolio', async () => {
    const account = await helpers.createAccount({ raw: true });
    const portfolio = await helpers.createPortfolio({ raw: true });
    const outOfWallet = await createTx({ accountId: account.id, amount: 100 });
    const expense = await createTx({ accountId: account.id, amount: 80 });
    const income = await createTx({
      accountId: account.id,
      amount: 30,
      transactionType: TRANSACTION_TYPES.income,
    });
    const withoutCash = await createTx({ accountId: account.id, amount: 500 });
    const balanceBefore = await balanceOf(account);

    const loan = await helpers.createLoan({
      payload: helpers.buildCreateLoanPayload({ currencyCode: global.BASE_CURRENCY_CODE }),
      raw: true,
    });
    const asset = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ accountCategory: ACCOUNT_CATEGORIES.asset }),
      raw: true,
    });
    const missingId = generateRandomRecordId();
    const cases: { name: string; transfer: BulkTransferTarget; status: number }[] = [
      {
        name: 'missing account',
        transfer: { kind: 'account', accountId: missingId },
        status: ERROR_CODES.NotFoundError,
      },
      {
        name: 'loan account',
        transfer: { kind: 'account', accountId: loan.id as RecordId },
        status: ERROR_CODES.ValidationError,
      },
      {
        name: 'asset account',
        transfer: { kind: 'account', accountId: asset.id },
        status: ERROR_CODES.ValidationError,
      },
      {
        name: 'missing portfolio',
        transfer: { kind: 'portfolio', portfolioId: missingId },
        status: ERROR_CODES.NotFoundError,
      },
      {
        name: 'unknown kind',
        transfer: { kind: 'nope' } as unknown as BulkTransferTarget,
        status: ERROR_CODES.ValidationError,
      },
    ];

    for (const { name, transfer, status } of cases) {
      const payload = { transactionIds: [outOfWallet.id], transfer };
      const preview = await helpers.previewBulkTransfer({ payload });
      const update = await helpers.bulkUpdateTransactions({ payload: { ...payload, note: 'x' } });
      expect({ name, preview: preview.statusCode, update: update.statusCode }).toEqual({
        name,
        preview: status,
        update: status,
      });
    }
    expect(await helpers.getTransactionById({ id: outOfWallet.id, raw: true })).toMatchObject({
      note: outOfWallet.note,
      transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    });

    await helpers.createCustomCurrency({
      payload: { code: 'USDT', name: 'Tether', decimals: 6, rate: { value: 4 } },
    });
    const customAccount = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ currencyCode: 'USDT', initialBalance: 0 }),
      raw: true,
    });
    const customExpense = await createTx({ accountId: customAccount.id, amount: 25 });

    const walletResult = await helpers.bulkUpdateTransactions({
      payload: { transactionIds: [outOfWallet.id], transfer: { kind: 'out_of_wallet' } },
      raw: true,
    });
    expect(walletResult.updatedIds).toEqual([outOfWallet.id]);

    const portfolioResult = await helpers.bulkUpdateTransactions({
      payload: {
        transactionIds: [expense.id, income.id, customExpense.id],
        note: 'invested',
        transfer: { kind: 'portfolio', portfolioId: portfolio.id },
      },
      raw: true,
    });
    expect(portfolioResult).toMatchObject({ updatedCount: 3, transferredCount: 2 });
    await helpers.bulkUpdateTransactions({
      payload: {
        transactionIds: [withoutCash.id],
        transfer: { kind: 'portfolio', portfolioId: portfolio.id, affectsCash: false },
      },
      raw: true,
    });

    const transactions = await listTransactions();
    const natureById = new Map(transactions.map((tx) => [tx.id, tx.transferNature]));
    expect(natureById.get(customExpense.id)).toBe(TRANSACTION_TRANSFER_NATURE.not_transfer);
    expect(natureById.get(outOfWallet.id)).toBe(TRANSACTION_TRANSFER_NATURE.transfer_out_wallet);
    for (const tx of [expense, income, withoutCash]) {
      expect(natureById.get(tx.id)).toBe(TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio);
    }
    expect(await balanceOf(account)).toBe(balanceBefore);

    const balances = await helpers.getPortfolioBalance({ portfolioId: portfolio.id, raw: true });
    expect(balances).toHaveLength(1);
    expect(Number(balances[0]!.availableCash)).toBe(80 - 30);
  });

  it('converts bank rows without touching the bank-owned balance', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'UAH',
      fn: async () => {
        global.mswMockServer.use(
          getMonobankTransactionsMock({
            response: [
              helpers.monobank.buildTransaction({ time: subDays(new Date(), 5), amount: -10000, balance: 90000 }),
            ],
            respectDateRange: true,
          }),
        );
        const { connectionId } = await helpers.monobank.pair('bulk-transfer-bank-rows');
        const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
        const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
          connectionId,
          accountExternalIds: [accounts.find((item) => item.currency === 'UAH')!.externalId],
          raw: true,
        });
        const bankAccountId = syncedAccounts[0]!.id as RecordId;
        const savings = await helpers.createAccount({
          payload: helpers.buildAccountPayload({ currencyCode: 'UAH', initialBalance: 0 }),
          raw: true,
        });
        const [bankRow] = await helpers.getTransactions({ accountIds: [bankAccountId], raw: true });
        expect(bankRow).toMatchObject({ accountType: ACCOUNT_TYPES.monobank, amount: 100 });
        const bankBalance = await balanceOf({ id: bankAccountId });

        await helpers.bulkUpdateTransactions({
          payload: { transactionIds: [bankRow!.id], transfer: { kind: 'account', accountId: savings.id } },
          raw: true,
        });

        const converted = await helpers.getTransactionById({ id: bankRow!.id, raw: true });
        expect(converted).toMatchObject({
          accountType: ACCOUNT_TYPES.monobank,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        });
        expect(await balanceOf({ id: bankAccountId })).toBe(bankBalance);
        expect(await balanceOf(savings)).toBe(100);
      },
    });
  });
});
