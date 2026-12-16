import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES, type RecordId } from '@bt/shared/types';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { waitForImportBatchDelete } from '@tests/helpers/import-export';
import { asUser, signUpSecondUser, withoutSession } from '@tests/helpers/share';

describe('DELETE /import/batch/:batchId', () => {
  it('deletes every transaction of the batch and restores the account balance', async () => {
    const account = await helpers.createAccount({ raw: true });
    const balanceBeforeImport = account.currentBalance;

    const summary = await helpers.runCsvImport({
      accountId: account.id,
      currencyCode: account.currencyCode,
      recalculateBalance: true,
    });

    const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    expect(result.deletedCount).toBe(2);
    expect(result.deletedIds.toSorted()).toEqual(summary.newTransactionIds.toSorted());

    const remaining = await helpers.getTransactions({ batchId: summary.batchId, raw: true });
    expect(remaining).toHaveLength(0);

    const accountAfterDelete = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterDelete.currentBalance).toBe(balanceBeforeImport);
  });

  it('restores current and initial balance when the import absorbed its rows into the opening balance', async () => {
    const account = await helpers.createAccount({ raw: true });
    const historyBeforeImport = await helpers.getBalanceHistory({ accountId: account.id, raw: true });

    const summary = await helpers.runCsvImport({
      accountId: account.id,
      currencyCode: account.currencyCode,
      recalculateBalance: false,
    });

    const accountAfterImport = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterImport.currentBalance).toBe(account.currentBalance);

    await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });

    const accountAfterDelete = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterDelete.currentBalance).toBe(account.currentBalance);
    expect(accountAfterDelete.initialBalance).toBe(account.initialBalance);

    // Compared as value sets: the days the deleted rows sat on keep flat records.
    const historyAfterDelete = await helpers.getBalanceHistory({ accountId: account.id, raw: true });
    expect(new Set(historyAfterDelete.map((record) => record.amount))).toEqual(
      new Set(historyBeforeImport.map((record) => record.amount)),
    );
  });

  it('restores both balances when a recalculating import absorbed rows older than the latest transaction', async () => {
    const account = await helpers.createAccount({ raw: true });
    // Newer than both CSV rows, so the import classifies them as history and absorbs them.
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: account.id, time: new Date('2024-06-01').toISOString() }),
      raw: true,
    });
    const accountBeforeImport = await helpers.getAccount({ id: account.id, raw: true });

    const summary = await helpers.runCsvImport({
      accountId: account.id,
      currencyCode: account.currencyCode,
      recalculateBalance: true,
    });

    const accountAfterImport = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterImport.currentBalance).toBe(accountBeforeImport.currentBalance);
    expect(accountAfterImport.initialBalance).not.toBe(accountBeforeImport.initialBalance);

    await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });

    const accountAfterDelete = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterDelete.currentBalance).toBe(accountBeforeImport.currentBalance);
    expect(accountAfterDelete.initialBalance).toBe(accountBeforeImport.initialBalance);
  });

  it('restores the opening balance when every imported row was already deleted by hand', async () => {
    const account = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });

    const manualDelete = await helpers.bulkDeleteTransactions({
      payload: { transactionIds: summary.newTransactionIds },
    });
    expect(manualDelete.statusCode).toBe(200);
    const accountAfterManualDelete = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterManualDelete.initialBalance).not.toBe(account.initialBalance);

    expect((await helpers.getTrash({ raw: true })).map((entry) => entry.id).toSorted()).toEqual(
      summary.newTransactionIds.toSorted(),
    );

    // The undo also removes the batch rows sitting in the trash, without moving the balance again.
    const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    expect(result.deletedCount).toBe(summary.newTransactionIds.length);
    expect(result.deletedIds.toSorted()).toEqual(summary.newTransactionIds.toSorted());
    expect(await helpers.getTrash({ raw: true })).toEqual([]);

    const accountAfterDelete = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterDelete.currentBalance).toBe(account.currentBalance);
    expect(accountAfterDelete.initialBalance).toBe(account.initialBalance);

    // The batch row is gone with the first undo, so a repeat reverses nothing.
    await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    const accountAfterRepeat = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterRepeat.initialBalance).toBe(account.initialBalance);
  });

  it('undoes one of two imports absorbed into the same account and leaves the other intact', async () => {
    const account = await helpers.createAccount({ raw: true });
    const first = await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });
    const accountAfterFirstImport = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterFirstImport.initialBalance).not.toBe(account.initialBalance);
    // Expenses 10 + 20 + 5, so this batch absorbs 35 against the first batch's 30.
    const second = await helpers.runCsvImport({
      accountId: account.id,
      currencyCode: account.currencyCode,
      extraRows: [`2024-01-18,5.00,Snack,,A,${account.currencyCode},expense`],
    });
    expect(second.newTransactionIds).toHaveLength(3);

    await helpers.deleteImportBatch({ batchId: first.batchId, raw: true });

    const accountAfterFirstUndo = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterFirstUndo.currentBalance).toBe(account.currentBalance);
    expect(Number(accountAfterFirstUndo.initialBalance)).toBe(Number(account.initialBalance) + 35);
    const secondBatchRows = await helpers.getTransactions({ batchId: second.batchId, raw: true });
    expect(secondBatchRows.map((tx) => tx.id).toSorted()).toEqual(second.newTransactionIds.toSorted());

    await helpers.deleteImportBatch({ batchId: second.batchId, raw: true });

    const accountAfterSecondUndo = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterSecondUndo.initialBalance).toBe(account.initialBalance);
  });

  it('undoes a batch requested with an upper-cased batchId', async () => {
    const account = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });

    const result = await helpers.deleteImportBatch({ batchId: summary.batchId.toUpperCase(), raw: true });
    expect(result.deletedCount).toBe(summary.newTransactionIds.length);

    const accountAfterDelete = await helpers.getAccount({ id: account.id, raw: true });
    expect(accountAfterDelete.currentBalance).toBe(account.currentBalance);
    expect(accountAfterDelete.initialBalance).toBe(account.initialBalance);
  });

  it('deletes an account the import created when it has no other transactions', async () => {
    const summary = await helpers.runCsvImport({ currencyCode: global.BASE_CURRENCY_CODE });
    const created = (await helpers.getAccounts()).find((account) => account.name === 'A')!;
    expect(created).toBeDefined();

    const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    expect(result.deletedCount).toBe(2);

    expect((await helpers.getAccounts()).find((account) => account.id === created.id)).toBeUndefined();
  });

  it('keeps an account the import created when the user added a transaction to it', async () => {
    const summary = await helpers.runCsvImport({ currencyCode: global.BASE_CURRENCY_CODE });
    const created = (await helpers.getAccounts()).find((account) => account.name === 'A')!;
    const [manualTx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: created.id, transactionType: TRANSACTION_TYPES.income }),
      raw: true,
    });
    const accountBeforeDelete = await helpers.getAccount({ id: created.id, raw: true });

    await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });

    const remaining = await helpers.getTransactions({ accountIds: [created.id], raw: true });
    expect(remaining.map((tx) => tx.id)).toEqual([manualTx!.id]);

    // Only the two imported expenses (10 + 20) come off the balance.
    const accountAfterDelete = await helpers.getAccount({ id: created.id, raw: true });
    expect(Number(accountAfterDelete.currentBalance)).toBe(Number(accountBeforeDelete.currentBalance) + 30);
    expect(accountAfterDelete.initialBalance).toBe(accountBeforeDelete.initialBalance);
  });

  it('reverts the entered-balance shift on a created account the user added a transaction to', async () => {
    const summary = await helpers.runCsvImport({ currencyCode: global.BASE_CURRENCY_CODE, enteredBalance: 500 });
    const created = (await helpers.getAccounts()).find((account) => account.name === 'A')!;
    expect(Number(created.currentBalance)).toBe(500);
    expect(Number(created.initialBalance)).toBe(530);

    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: created.id,
        amount: 50,
        transactionType: TRANSACTION_TYPES.expense,
      }),
      raw: true,
    });

    await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });

    const accountAfterDelete = await helpers.getAccount({ id: created.id, raw: true });
    expect(Number(accountAfterDelete.initialBalance)).toBe(0);
    expect(Number(accountAfterDelete.currentBalance)).toBe(-50);
  });

  it('undoes a batch that both created an account and absorbed into a linked one', async () => {
    const linked = await helpers.createAccount({ raw: true });

    const summary = await helpers.runCsvImport({ currencyCode: linked.currencyCode, incomeAccountId: linked.id });
    expect((await helpers.getAccounts()).some((account) => account.name === 'A')).toBe(true);
    const linkedAfterImport = await helpers.getAccount({ id: linked.id, raw: true });
    expect(linkedAfterImport.initialBalance).not.toBe(linked.initialBalance);

    const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    expect(result.deletedCount).toBe(3);

    expect((await helpers.getAccounts()).map((account) => account.id)).toEqual([linked.id]);

    const linkedAfterDelete = await helpers.getAccount({ id: linked.id, raw: true });
    expect(linkedAfterDelete.currentBalance).toBe(linked.currentBalance);
    expect(linkedAfterDelete.initialBalance).toBe(linked.initialBalance);
  });

  it('deleting an account removes its batch effects, so a later undo is a no-op', async () => {
    const account = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({
      accountId: account.id,
      currencyCode: account.currencyCode,
      recalculateBalance: false,
    });

    const accountDelete = await helpers.deleteAccount({ id: account.id, raw: false });
    expect(accountDelete.statusCode).toBe(200);

    const response = await helpers.deleteImportBatch({ batchId: summary.batchId });
    expect(response.statusCode).toBe(200);
    expect(response.body.response).toEqual({ deletedCount: 0, deletedIds: [] });
  });

  it('is a no-op success for a batchId with no matching transactions', async () => {
    const result = await helpers.deleteImportBatch({
      batchId: '00000000-0000-0000-0000-000000000000',
      raw: true,
    });

    expect(result).toEqual({ deletedCount: 0, deletedIds: [] });
  });

  it('rejects a non-uuid batchId', async () => {
    const response = await helpers.deleteImportBatch({ batchId: 'not-a-uuid' });

    expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
  });

  it('returns 401 for an unauthenticated request', async () => {
    const response = await withoutSession(() =>
      helpers.deleteImportBatch({ batchId: '00000000-0000-0000-0000-000000000000' }),
    );

    expect(response.statusCode).toBe(401);
  });

  it("never deletes another user's batch, even when the batchId is known", async () => {
    const account = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });

    const otherUser = await signUpSecondUser();
    const otherResult = await asUser({
      cookies: otherUser.cookies,
      fn: () => helpers.deleteImportBatch({ batchId: summary.batchId, raw: true }),
    });
    // Scoped to the caller, so another user's batchId resolves as the no-op
    // success case (see the "no matching transactions" test above) — not a leak.
    expect(otherResult).toEqual({ deletedCount: 0, deletedIds: [] });

    // The owner's transactions must still be there — the other user's attempt was a no-op.
    const stillThere = await helpers.getTransactions({ batchId: summary.batchId, raw: true });
    expect(stillThere).toHaveLength(2);
  });

  it('undoes a batch on an account linked after the import, with or without a seam, and refuses while its first sync is pending', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const seamAccount = await helpers.createAccount({
          payload: helpers.buildAccountPayload({ currencyCode: 'USD' }),
          raw: true,
        });
        const today = new Date().toISOString().slice(0, 10);
        const summary = await helpers.runCsvImport({
          accountId: seamAccount.id,
          currencyCode: 'USD',
          extraRows: [`${today},5.00,Today,,A,USD,expense`],
        });

        const { connectionId } = await helpers.linkToLunchFlow({ accountId: seamAccount.id, balance: 0 });
        const before = await helpers.snapshotSeamAccount({ accountId: seamAccount.id });

        expect((await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true })).deletedCount).toBe(3);

        expect(await helpers.getTransactions({ batchId: summary.batchId, raw: true })).toEqual([]);
        // Only the two rows before the seam (−10, −20) leave the derived history.
        await helpers.expectImportOnlyMovedOpening({ accountId: seamAccount.id, before, shift: -30 });

        const account = await helpers.createAccount({
          payload: helpers.buildAccountPayload({ currencyCode: 'USD' }),
          raw: true,
        });
        const undone = await helpers.runCsvImport({ accountId: account.id, currencyCode: 'USD' });
        const pending = await helpers.runCsvImport({ accountId: account.id, currencyCode: 'USD' });

        await helpers.linkToLunchFlow({ accountId: account.id, connectionId, externalAccountId: '1002', balance: 0 });
        await helpers.dropSeam({ accountId: account.id });
        const linked = await helpers.snapshotSeamAccount({ accountId: account.id });

        expect((await helpers.deleteImportBatch({ batchId: undone.batchId, raw: true })).deletedCount).toBe(2);
        expect(await helpers.snapshotSeamAccount({ accountId: account.id })).toEqual(linked);

        await helpers.markFirstSyncPending({ accountId: account.id });
        const pendingState = await helpers.snapshotSeamAccount({ accountId: account.id });
        const response = await helpers.deleteImportBatch({ batchId: pending.batchId });
        expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
        expect((response.body.response as unknown as { message: string }).message).toBe(
          t({ key: 'importExport.batchDeleteFirstSyncPending', locale: 'en' }),
        );
        expect((response.body.response as unknown as { message: string }).message).not.toContain(
          'batchDeleteFirstSyncPending',
        );

        // Blocked before deletion, not partially applied.
        expect(await helpers.getTransactions({ batchId: pending.batchId, raw: true })).toHaveLength(2);
        expect(await helpers.snapshotSeamAccount({ accountId: account.id })).toEqual(pendingState);
      },
    });
  });

  it('undoes an emptied batch whose created account was later connected to a bank, keeping the account', async () => {
    await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
    const summary = await helpers.runCsvImport({ currencyCode: 'USD' });
    const created = (await helpers.getAccounts()).find((account) => account.name === 'A')!;
    expect(created).toBeDefined();

    const manualDelete = await helpers.bulkDeleteTransactions({
      payload: { transactionIds: summary.newTransactionIds },
    });
    expect(manualDelete.statusCode).toBe(200);
    await helpers.linkToLunchFlow({ accountId: created.id, balance: 0 });

    const historyBeforeUndo = await helpers.getBatchesHistory({ raw: true });
    expect(historyBeforeUndo.items.map((item) => item.batchId)).toEqual([summary.batchId]);

    const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    expect(result.deletedIds.toSorted()).toEqual(summary.newTransactionIds.toSorted());
    expect(await helpers.getTrash({ raw: true })).toEqual([]);

    expect(await helpers.getBatchesHistory({ raw: true })).toEqual({ items: [], totalCount: 0 });
    expect((await helpers.getAccounts()).some((account) => account.id === created.id)).toBe(true);
  });

  it('unlinks (but does not delete) a transfer leg linked to a transaction outside the batch', async () => {
    const account = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });

    const otherAccount = await helpers.createAccount({ raw: true });
    const [manualTx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: otherAccount.id,
        transactionType: TRANSACTION_TYPES.income,
      }),
      raw: true,
    });

    const linkedBatchTxId = summary.newTransactionIds[0]!;
    await helpers.linkTransactions({
      payload: { ids: [[manualTx!.id as RecordId, linkedBatchTxId as RecordId]] },
      raw: true,
    });

    const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    expect(result.deletedCount).toBe(2);
    expect(result.deletedIds.toSorted()).toEqual(summary.newTransactionIds.toSorted());

    const remainingBatchTxs = await helpers.getTransactions({ batchId: summary.batchId, raw: true });
    expect(remainingBatchTxs).toHaveLength(0);

    // The linked transaction survives, demoted to a standalone out-of-wallet row.
    const [manualTxAfter] = await helpers.getTransactions({ accountIds: [otherAccount.id], raw: true });
    expect(manualTxAfter?.id).toBe(manualTx!.id);
    expect(manualTxAfter?.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.transfer_out_wallet);
    expect(manualTxAfter?.transferId).toBeNull();
  });

  it('hard-deletes the linked external transaction too when deleteLinkedTransfers is true', async () => {
    const account = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });

    const otherAccount = await helpers.createAccount({ raw: true });
    const [manualTx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: otherAccount.id,
        transactionType: TRANSACTION_TYPES.income,
      }),
      raw: true,
    });

    const linkedBatchTxId = summary.newTransactionIds[0]!;
    await helpers.linkTransactions({
      payload: { ids: [[manualTx!.id as RecordId, linkedBatchTxId as RecordId]] },
      raw: true,
    });

    const result = await helpers.deleteImportBatch({
      batchId: summary.batchId,
      deleteLinkedTransfers: true,
      raw: true,
    });
    expect(result.deletedCount).toBe(3);
    expect(result.deletedIds.toSorted()).toEqual([...summary.newTransactionIds, manualTx!.id].toSorted());

    const manualTxAfter = await helpers.getTransactions({ accountIds: [otherAccount.id], raw: true });
    expect(manualTxAfter).toHaveLength(0);
  });

  it('deletes a trashed linked external transaction too when deleteLinkedTransfers is true', async () => {
    const account = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });

    const otherAccount = await helpers.createAccount({ raw: true });
    const [manualTx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: otherAccount.id,
        transactionType: TRANSACTION_TYPES.income,
      }),
      raw: true,
    });

    const linkedBatchTxId = summary.newTransactionIds[0]!;
    await helpers.linkTransactions({
      payload: { ids: [[manualTx!.id as RecordId, linkedBatchTxId as RecordId]] },
      raw: true,
    });
    expect((await helpers.deleteTransaction({ id: linkedBatchTxId })).statusCode).toBe(200);
    const [trashEntry, ...otherEntries] = await helpers.getTrash({ raw: true });
    expect(otherEntries).toEqual([]);
    expect(trashEntry!.transactions.map((tx) => tx.id).toSorted()).toEqual([linkedBatchTxId, manualTx!.id].toSorted());

    const result = await helpers.deleteImportBatch({
      batchId: summary.batchId,
      deleteLinkedTransfers: true,
      raw: true,
    });
    expect(result.deletedCount).toBe(3);
    expect(result.deletedIds.toSorted()).toEqual([...summary.newTransactionIds, manualTx!.id].toSorted());
    expect(await helpers.getTrash({ raw: true })).toEqual([]);
  });

  it('deletes an intra-batch transfer pair fully and counts both legs', async () => {
    const account = await helpers.createAccount({ raw: true });
    const otherAccount = await helpers.createAccount({ raw: true });
    const summary = await helpers.runCsvImport({
      accountId: account.id,
      currencyCode: account.currencyCode,
      incomeAccountId: otherAccount.id,
    });
    expect(summary.newTransactionIds).toHaveLength(3);

    const imported = await helpers.getTransactions({ batchId: summary.batchId, raw: true });
    const income = imported.find((tx) => tx.transactionType === TRANSACTION_TYPES.income)!;
    const expense = imported.find((tx) => tx.transactionType === TRANSACTION_TYPES.expense)!;
    await helpers.linkTransactions({
      payload: { ids: [[income.id as RecordId, expense.id as RecordId]] },
      raw: true,
    });

    const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
    expect(result.deletedCount).toBe(3);
    expect(result.deletedIds.toSorted()).toEqual(summary.newTransactionIds.toSorted());

    const remaining = await helpers.getTransactions({ batchId: summary.batchId, raw: true });
    expect(remaining).toHaveLength(0);

    for (const linked of [account, otherAccount]) {
      const afterDelete = await helpers.getAccount({ id: linked.id, raw: true });
      expect(afterDelete.currentBalance).toBe(linked.currentBalance);
      expect(afterDelete.initialBalance).toBe(linked.initialBalance);
    }
  });
});

describe('background delete for batches above the sync cap', () => {
  const OVERSIZED_BATCH_ROWS = 101;
  const IMPORT_TIMEOUT_MS = 120_000;

  it('reports idle when no delete job exists', async () => {
    const status = await helpers.getImportBatchDeleteStatus({ raw: true });

    expect(status).toEqual({ state: 'idle' });
  });

  it('returns 401 for an unauthenticated status request', async () => {
    const response = await withoutSession(() => helpers.getImportBatchDeleteStatus());

    expect(response.statusCode).toBe(401);
  });

  it(
    'answers 202 with a job id, deletes every row in the background and restores current and initial balance',
    async () => {
      const account = await helpers.createAccount({ raw: true });

      const summary = await helpers.runCsvImport({
        accountId: account.id,
        currencyCode: account.currencyCode,
        recalculateBalance: false,
        extraRows: Array.from(
          { length: OVERSIZED_BATCH_ROWS - 2 },
          (_, i) => `2024-02-01,${(1 + i * 0.01).toFixed(2)},Row ${i},,A,${account.currencyCode},expense`,
        ),
        timeoutMs: IMPORT_TIMEOUT_MS,
      });
      expect(summary.newTransactionIds).toHaveLength(OVERSIZED_BATCH_ROWS);

      const accountAfterImport = await helpers.getAccount({ id: account.id, raw: true });
      expect(accountAfterImport.currentBalance).toBe(account.currentBalance);
      expect(accountAfterImport.initialBalance).not.toBe(account.initialBalance);

      const response = await helpers.deleteImportBatch({ batchId: summary.batchId });
      expect(response.statusCode).toBe(202);
      const { jobId } = response.body.response as unknown as { jobId: string };
      expect(jobId).toEqual(expect.any(String));

      const inflight = await helpers.getImportBatchDeleteStatus({ raw: true });
      expect(inflight.state).not.toBe('idle');

      // Whether the worker already holds the lock (route guard) or not yet (enqueue
      // guard), a second delete is refused while the first is in flight.
      const second = await helpers.deleteImportBatch({ batchId: summary.batchId });
      expect(second.statusCode).toBe(423);

      const status = await waitForImportBatchDelete({ timeoutMs: IMPORT_TIMEOUT_MS });
      expect(status).toEqual({ state: 'completed', jobId, deletedCount: OVERSIZED_BATCH_ROWS });

      // The lock is released with the job, so writes flow again.
      const afterDelete = await helpers.createAccount();
      expect(afterDelete.statusCode).toBe(200);

      const remaining = await helpers.getTransactions({ batchId: summary.batchId, raw: true });
      expect(remaining).toHaveLength(0);

      const accountAfterDelete = await helpers.getAccount({ id: account.id, raw: true });
      expect(accountAfterDelete.currentBalance).toBe(account.currentBalance);
      expect(accountAfterDelete.initialBalance).toBe(account.initialBalance);
    },
    IMPORT_TIMEOUT_MS * 3,
  );

  it(
    'rejects an oversized batch on a bank-linked account awaiting its first sync immediately instead of queueing it',
    async () => {
      await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ currencyCode: 'USD' }),
        raw: true,
      });
      const summary = await helpers.runCsvImport({
        accountId: account.id,
        currencyCode: 'USD',
        extraRows: Array.from(
          { length: OVERSIZED_BATCH_ROWS - 2 },
          (_, i) => `2024-02-01,${(1 + i * 0.01).toFixed(2)},Row ${i},,A,USD,expense`,
        ),
        timeoutMs: IMPORT_TIMEOUT_MS,
      });
      expect(summary.newTransactionIds).toHaveLength(OVERSIZED_BATCH_ROWS);

      await helpers.linkToLunchFlow({ accountId: account.id, balance: 0 });
      await helpers.markFirstSyncPending({ accountId: account.id });

      const response = await helpers.deleteImportBatch({ batchId: summary.batchId });
      expect(response.statusCode).toBe(ERROR_CODES.ValidationError);

      const status = await helpers.getImportBatchDeleteStatus({ raw: true });
      expect(status).toEqual({ state: 'idle' });

      const remaining = await helpers.getTransactions({ batchId: summary.batchId, limit: 1000, raw: true });
      expect(remaining).toHaveLength(OVERSIZED_BATCH_ROWS);
    },
    IMPORT_TIMEOUT_MS * 2,
  );
});
