import { beforeEach, describe, expect, it, jest } from '@jest/globals';

interface MockRow {
  id: string;
  accountId: string;
  transferId?: string | null;
  transferNature?: string;
}

interface MockBatch {
  id: string;
  importedAt: Date;
  finishedAt: Date | null;
  destroy: jest.Mock<() => Promise<void>>;
}

interface MockEffect {
  accountId: string;
  absorbedAmount: Money;
  createdByImport: boolean;
}

interface AbsorbParams {
  userId: number;
  accountId: string;
  amountDelta: Money;
}

const findWithFiltersMock = jest.fn<() => Promise<MockRow[]>>();
const transactionsFindAllMock = jest.fn<() => Promise<{ id: string; transferId: string }[]>>();
const mergedRowsMock = jest.fn<() => Promise<{ id: string; accountId: string }[]>>();
const rowRecheckMock = jest.fn<() => Promise<{ id: string; accountId: string; accountType: string; time: Date }[]>>();
const accountsFindAllMock = jest.fn<() => Promise<{ id: string; type: string }[]>>();
const updateTransactionsMock = jest.fn<(params: unknown) => Promise<unknown>>();
const batchFindOneMock = jest.fn<(params: unknown) => Promise<MockBatch | null>>();
const effectsFindAllMock = jest.fn<(params: unknown) => Promise<MockEffect[]>>();
const absorbMock = jest.fn<(params: AbsorbParams) => Promise<unknown>>();
const lockAccountRowMock =
  jest.fn<
    (params: {
      accountId: string;
    }) => Promise<{ id: string; type: string; seamBalance?: Money; externalData?: unknown } | null>
  >();
const revalueMock = jest.fn<(params: { accountId: string }) => Promise<unknown>>();
const deleteAccountByIdMock = jest.fn<(params: { id: string; userId: number }) => Promise<unknown>>();
const bulkDeleteMock =
  jest.fn<
    (params: { userId: number; transactionIds: string[] }) => Promise<{ deletedCount: number; deletedIds: string[] }>
  >();

jest.mock('@models/transactions.model', () => ({
  __esModule: true,
  findWithFilters: () => findWithFiltersMock(),
}));

jest.mock('@models/transactions-query', () => ({
  __esModule: true,
  countTransactions: async () => 0,
  findTransactions: async (params: { paranoid?: boolean; attributes?: unknown }) => {
    if (params.paranoid !== false) {
      return JSON.stringify(params.attributes).includes('transferId') ? transactionsFindAllMock() : rowRecheckMock();
    }
    return JSON.stringify(params.attributes) === '["id","accountId"]' ? mergedRowsMock() : [];
  },
  updateTransactions: (params: unknown) => updateTransactionsMock(params),
}));

jest.mock('@models/accounts.model', () => ({
  __esModule: true,
  default: { findAll: () => accountsFindAllMock() },
}));

jest.mock('@models/import-batches.model', () => ({
  __esModule: true,
  default: { findOne: (params: unknown) => batchFindOneMock(params) },
}));

jest.mock('@models/import-batch-account-effects.model', () => ({
  __esModule: true,
  default: { findAll: (params: unknown) => effectsFindAllMock(params) },
}));

jest.mock('@services/accounts.service', () => ({
  __esModule: true,
  deleteAccountById: (params: { id: string; userId: number }) => deleteAccountByIdMock(params),
}));

jest.mock('@services/accounts/absorb-balance-adjustment', () => ({
  __esModule: true,
  absorbBalanceAdjustment: (params: AbsorbParams) => absorbMock(params),
}));

jest.mock('@services/accounts/lock-account-row', () => ({
  __esModule: true,
  lockAccountRow: (params: { accountId: string }) => lockAccountRowMock(params),
}));

jest.mock('@services/transactions/bulk-delete', () => ({
  __esModule: true,
  bulkDelete: (params: { userId: number; transactionIds: string[] }) => bulkDeleteMock(params),
}));

jest.mock('@services/balances/revalue-balance-history.service', () => ({
  __esModule: true,
  revalueBalanceHistory: (params: { accountId: string }) => revalueMock(params),
}));

// The real wrapper needs a DB connection this unit test has none of. Running the body
// straight through is what a committed run looks like to the caller.
jest.mock('@services/common/with-transaction', () => ({
  __esModule: true,
  withTransaction: <T extends unknown[], R>(fn: (...args: T) => Promise<R>) => fn,
}));

/* eslint-disable import/first */
import { ACCOUNT_TYPES, TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { LockedError, ValidationError } from '@js/errors';
import { Op } from 'sequelize';

import { ImportBatchTooLargeError, deleteImportBatch } from './delete-batch.service';
/* eslint-enable import/first */

const USER_ID = 1;
const BATCH_ID = 'batch-1';
const HOUR_MS = 60 * 60 * 1000;

function mockRows(count: number) {
  const rows = Array.from({ length: count }, (_, i) => ({
    id: `tx-${i}`,
    accountId: 'acc-1',
    accountType: ACCOUNT_TYPES.system,
    time: new Date(Date.now() - 10 * 24 * HOUR_MS),
  }));
  findWithFiltersMock.mockResolvedValue(rows);
  return rows;
}

/** The plan reads the rows before and after the locks; the closing pass finds the batch emptied. */
function mockRowsDeletedOneByOne(rows: MockRow[]) {
  findWithFiltersMock.mockReset();
  findWithFiltersMock.mockResolvedValueOnce(rows).mockResolvedValueOnce(rows).mockResolvedValue([]);
}

function mockBatch({ importedAt, finishedAt }: { importedAt: Date; finishedAt: Date | null }): MockBatch {
  const batch: MockBatch = { id: 'batch-row-1', importedAt, finishedAt, destroy: jest.fn<() => Promise<void>>() };
  batchFindOneMock.mockResolvedValue(batch);
  return batch;
}

describe('deleteImportBatch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    lockAccountRowMock.mockImplementation(async ({ accountId }) => ({ id: accountId, type: ACCOUNT_TYPES.system }));
    batchFindOneMock.mockResolvedValue(null);
    effectsFindAllMock.mockResolvedValue([]);
    mergedRowsMock.mockResolvedValue([]);
    rowRecheckMock.mockResolvedValue([]);
    accountsFindAllMock.mockResolvedValue([]);
  });

  it('throws ImportBatchTooLargeError above the sync cap without deleting anything', async () => {
    mockRows(101);

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).rejects.toBeInstanceOf(
      ImportBatchTooLargeError,
    );

    expect(bulkDeleteMock).not.toHaveBeenCalled();
  });

  it('deletes an at-cap batch in a single bulkDelete call', async () => {
    mockRows(100);

    const result = await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID });

    expect(bulkDeleteMock).toHaveBeenCalledTimes(1);
    expect(bulkDeleteMock.mock.calls[0]![0].transactionIds).toHaveLength(100);
    expect(result.deletedCount).toBe(100);
    expect(result.deletedIds).toHaveLength(100);
  });

  it('locks the affected accounts before deleting and reverses nothing when the batch has no batch row', async () => {
    mockRows(2);
    effectsFindAllMock.mockResolvedValue([
      { accountId: 'acc-2', absorbedAmount: Money.fromDecimal(15), createdByImport: false },
    ]);

    const result = await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID });

    expect(lockAccountRowMock.mock.calls).toEqual([[{ accountId: 'acc-1' }]]);
    expect(lockAccountRowMock.mock.invocationCallOrder[0]!).toBeLessThan(bulkDeleteMock.mock.invocationCallOrder[0]!);
    expect(absorbMock).not.toHaveBeenCalled();
    expect(result).toEqual({ deletedCount: 2, deletedIds: ['tx-0', 'tx-1'] });
  });

  it('deletes above the cap one row per bulkDelete call when maxRows is lifted (the background worker path)', async () => {
    mockRowsDeletedOneByOne(mockRows(1001));
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });

    const result = await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID, maxRows: Infinity });

    expect(bulkDeleteMock).toHaveBeenCalledTimes(1001);
    expect(bulkDeleteMock.mock.calls.every(([params]) => params.transactionIds.length === 1)).toBe(true);
    expect(batch.destroy).toHaveBeenCalledTimes(1);
    expect(bulkDeleteMock.mock.invocationCallOrder.at(-1)!).toBeLessThan(batch.destroy.mock.invocationCallOrder[0]!);
    expect(result.deletedCount).toBe(1001);
  });

  it('deletes an intra-batch transfer pair with a single call on the background worker path', async () => {
    mockRowsDeletedOneByOne([
      {
        id: 'tx-0',
        accountId: 'acc-1',
        transferId: 'transfer-1',
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      },
      {
        id: 'tx-1',
        accountId: 'acc-2',
        transferId: 'transfer-1',
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      },
    ]);
    transactionsFindAllMock.mockResolvedValue([
      { id: 'tx-0', transferId: 'transfer-1' },
      { id: 'tx-1', transferId: 'transfer-1' },
    ]);

    const result = await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID, maxRows: Infinity });

    expect(bulkDeleteMock.mock.calls.map(([params]) => params.transactionIds)).toEqual([['tx-0']]);
    expect(result).toEqual({ deletedCount: 2, deletedIds: ['tx-0', 'tx-1'] });
  });

  it('leaves the batch row and its absorbs in place when a row fails mid-run on the background worker path', async () => {
    mockRowsDeletedOneByOne(mockRows(5));
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    effectsFindAllMock.mockResolvedValue([
      { accountId: 'acc-1', absorbedAmount: Money.fromDecimal(15), createdByImport: false },
    ]);
    bulkDeleteMock.mockResolvedValueOnce({ deletedCount: 1, deletedIds: ['tx-0'] });
    bulkDeleteMock.mockRejectedValueOnce(new Error('db down'));

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID, maxRows: Infinity })).rejects.toThrow(
      'db down',
    );

    expect(bulkDeleteMock).toHaveBeenCalledTimes(2);
    expect(absorbMock).not.toHaveBeenCalled();
    expect(batch.destroy).not.toHaveBeenCalled();
  });

  it('reports every batch row as deleted even when bulkDelete skips a cascade-deleted intra-batch twin', async () => {
    findWithFiltersMock.mockResolvedValue([
      {
        id: 'tx-0',
        accountId: 'acc-1',
        transferId: 'transfer-1',
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      },
      {
        id: 'tx-1',
        accountId: 'acc-1',
        transferId: 'transfer-1',
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      },
    ]);
    transactionsFindAllMock.mockResolvedValue([
      { id: 'tx-0', transferId: 'transfer-1' },
      { id: 'tx-1', transferId: 'transfer-1' },
    ]);
    bulkDeleteMock.mockResolvedValue({ deletedCount: 1, deletedIds: ['tx-0'] });

    const result = await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID });

    expect(bulkDeleteMock).toHaveBeenCalledTimes(1);
    expect(updateTransactionsMock).not.toHaveBeenCalled();
    expect(result).toEqual({ deletedCount: 2, deletedIds: ['tx-0', 'tx-1'] });
  });

  it('rejects, without mutating anything, when a batch leg is linked to a loan payment outside the batch', async () => {
    findWithFiltersMock.mockResolvedValue([
      {
        id: 'tx-0',
        accountId: 'acc-1',
        transferId: 'transfer-1',
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      },
    ]);
    transactionsFindAllMock.mockResolvedValue([
      { id: 'tx-0', transferId: 'transfer-1' },
      { id: 'loan-payment-outside-batch', transferId: 'transfer-1' },
    ]);

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).rejects.toThrow();

    expect(updateTransactionsMock).not.toHaveBeenCalled();
    expect(bulkDeleteMock).not.toHaveBeenCalled();
  });

  it('refuses with LockedError while the import is still running', async () => {
    mockRows(2);
    mockBatch({ importedAt: new Date(), finishedAt: null });
    effectsFindAllMock.mockResolvedValue([
      { accountId: 'acc-1', absorbedAmount: Money.fromDecimal(15), createdByImport: false },
    ]);

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).rejects.toBeInstanceOf(LockedError);

    expect(bulkDeleteMock).not.toHaveBeenCalled();
    expect(absorbMock).not.toHaveBeenCalled();
  });

  it('undoes an unfinished batch once the import is old enough to have crashed', async () => {
    mockRows(2);
    const batch = mockBatch({ importedAt: new Date(Date.now() - 4 * HOUR_MS), finishedAt: null });

    const result = await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID });

    expect(result).toEqual({ deletedCount: 2, deletedIds: ['tx-0', 'tx-1'] });
    expect(batch.destroy).toHaveBeenCalledTimes(1);
  });

  it('reverses each recorded non-zero absorb, locks effect-only accounts and destroys the batch row', async () => {
    mockRows(2);
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    effectsFindAllMock.mockResolvedValue([
      { accountId: 'acc-2', absorbedAmount: Money.fromDecimal(15), createdByImport: false },
      { accountId: 'acc-3', absorbedAmount: Money.zero(), createdByImport: true },
    ]);

    await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID });

    // Accounts locked in sorted order before the batch row, and the rows re-read under both locks.
    expect(batchFindOneMock.mock.calls).toEqual([
      [{ where: { userId: USER_ID, batchId: BATCH_ID } }],
      [{ where: { id: batch.id }, lock: true }],
    ]);
    const [unlockedBatchRead, batchLock] = batchFindOneMock.mock.invocationCallOrder;
    const accountLocks = lockAccountRowMock.mock.invocationCallOrder;
    expect(unlockedBatchRead!).toBeLessThan(accountLocks[0]!);
    expect(accountLocks[1]!).toBeLessThan(batchLock!);
    expect(batchLock!).toBeLessThan(findWithFiltersMock.mock.invocationCallOrder[1]!);
    expect(batchLock!).toBeLessThan(effectsFindAllMock.mock.invocationCallOrder[1]!);

    const bulkDeleteOrder = bulkDeleteMock.mock.invocationCallOrder[0]!;
    const accountsLockedBeforeDelete = lockAccountRowMock.mock.calls
      .filter((_, i) => lockAccountRowMock.mock.invocationCallOrder[i]! < bulkDeleteOrder)
      .map(([params]) => params.accountId);
    expect(accountsLockedBeforeDelete).toEqual(['acc-1', 'acc-2']);

    expect(absorbMock).toHaveBeenCalledTimes(1);
    const reversal = absorbMock.mock.calls[0]![0];
    expect(reversal).toMatchObject({ userId: USER_ID, accountId: 'acc-2' });
    expect(reversal.amountDelta.toCents()).toBe(-1500);

    expect(batch.destroy).toHaveBeenCalledTimes(1);
    expect(deleteAccountByIdMock.mock.calls).toEqual([[{ id: 'acc-3', userId: USER_ID }]]);
  });

  it('refuses, without taking a lock out of order, when the locked re-read finds the batch on another account', async () => {
    findWithFiltersMock.mockResolvedValueOnce([{ id: 'tx-0', accountId: 'acc-2' }]).mockResolvedValueOnce([
      { id: 'tx-0', accountId: 'acc-2' },
      { id: 'tx-1', accountId: 'acc-1' },
    ]);

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).rejects.toBeInstanceOf(LockedError);

    expect(lockAccountRowMock.mock.calls).toEqual([[{ accountId: 'acc-2' }]]);
    expect(updateTransactionsMock).not.toHaveBeenCalled();
    expect(bulkDeleteMock).not.toHaveBeenCalled();
  });

  it('ends as an empty undo when a concurrent undo removed the batch while this one waited for the locks', async () => {
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    batchFindOneMock.mockResolvedValueOnce(batch).mockResolvedValueOnce(null);
    effectsFindAllMock.mockResolvedValue([
      { accountId: 'acc-1', absorbedAmount: Money.fromDecimal(15), createdByImport: false },
    ]);
    findWithFiltersMock.mockResolvedValueOnce([{ id: 'tx-0', accountId: 'acc-1' }]).mockResolvedValue([]);

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).resolves.toEqual({
      deletedCount: 0,
      deletedIds: [],
    });

    expect(bulkDeleteMock).not.toHaveBeenCalled();
    expect(absorbMock).not.toHaveBeenCalled();
    expect(batch.destroy).not.toHaveBeenCalled();
  });

  it('leaves a row a sync merged mid-job to the bank and drops its marker in the closing pass (background path)', async () => {
    mockRowsDeletedOneByOne(mockRows(3));
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    bulkDeleteMock
      .mockResolvedValueOnce({ deletedCount: 1, deletedIds: ['tx-0'] })
      .mockRejectedValueOnce(new ValidationError({ message: 'bank row' }));
    mergedRowsMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ id: 'tx-1', accountId: 'acc-1' }]);
    rowRecheckMock.mockResolvedValue([
      { id: 'tx-1', accountId: 'acc-1', accountType: ACCOUNT_TYPES.monobank, time: new Date() },
    ]);
    accountsFindAllMock.mockResolvedValue([{ id: 'acc-1', type: ACCOUNT_TYPES.monobank }]);

    const result = await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID, maxRows: Infinity });

    expect(bulkDeleteMock.mock.calls.map(([params]) => params.transactionIds)).toEqual([['tx-0'], ['tx-1'], ['tx-2']]);
    expect(updateTransactionsMock.mock.calls).toEqual([
      [expect.objectContaining({ where: { id: { [Op.in]: ['tx-1'] } }, hooks: false })],
    ]);
    expect(batch.destroy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ deletedCount: 2, deletedIds: ['tx-0', 'tx-2'] });
  });

  it('fails the background undo, without the closing pass, on a refusal for a row that is still a user row', async () => {
    mockRowsDeletedOneByOne(mockRows(3));
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    bulkDeleteMock
      .mockResolvedValueOnce({ deletedCount: 1, deletedIds: ['tx-0'] })
      .mockRejectedValueOnce(new ValidationError({ message: 'refused' }));
    rowRecheckMock.mockResolvedValue([
      { id: 'tx-1', accountId: 'acc-1', accountType: ACCOUNT_TYPES.system, time: new Date() },
    ]);
    accountsFindAllMock.mockResolvedValue([{ id: 'acc-1', type: ACCOUNT_TYPES.monobank }]);

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID, maxRows: Infinity })).rejects.toThrow(
      'refused',
    );

    expect(bulkDeleteMock).toHaveBeenCalledTimes(2);
    expect(batch.destroy).not.toHaveBeenCalled();
  });

  it('still resolves with the deleted rows when deleting a created account fails after commit', async () => {
    mockRows(2);
    mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    effectsFindAllMock.mockResolvedValue([{ accountId: 'acc-3', absorbedAmount: Money.zero(), createdByImport: true }]);
    deleteAccountByIdMock.mockRejectedValueOnce(new Error('db down'));

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).resolves.toEqual({
      deletedCount: 2,
      deletedIds: ['tx-0', 'tx-1'],
    });
    expect(deleteAccountByIdMock).toHaveBeenCalledTimes(1);
  });

  it('deletes the rows but reverses no absorb on an account that is bank-linked now', async () => {
    mockRows(2);
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    effectsFindAllMock.mockResolvedValue([
      { accountId: 'acc-1', absorbedAmount: Money.fromDecimal(10), createdByImport: false },
      { accountId: 'acc-2', absorbedAmount: Money.fromDecimal(15), createdByImport: false },
    ]);
    lockAccountRowMock.mockImplementation(async ({ accountId }) => ({
      id: accountId,
      type: accountId === 'acc-2' ? ACCOUNT_TYPES.monobank : ACCOUNT_TYPES.system,
    }));

    await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID });

    expect(bulkDeleteMock).toHaveBeenCalledTimes(1);
    expect(absorbMock.mock.calls.map(([params]) => params.accountId)).toEqual(['acc-1']);
    expect(revalueMock).not.toHaveBeenCalled();
    expect(batch.destroy).toHaveBeenCalledTimes(1);
  });

  it('rejects, without deleting or reversing anything, while a linked account awaits its first sync', async () => {
    findWithFiltersMock.mockResolvedValue(
      Array.from({ length: 101 }, (_, i) => ({ id: `tx-${i}`, accountId: 'acc-1' })),
    );
    const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
    lockAccountRowMock.mockImplementation(async ({ accountId }) => ({
      id: accountId,
      type: ACCOUNT_TYPES.lunchflow,
      externalData: { bankConnection: { balanceReconciliation: { pendingAbsorb: true } } },
    }));

    await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).rejects.toBeInstanceOf(ValidationError);

    expect(bulkDeleteMock).not.toHaveBeenCalled();
    expect(absorbMock).not.toHaveBeenCalled();
    expect(batch.destroy).not.toHaveBeenCalled();
  });

  describe('on an account with a bank seam', () => {
    const mockSeamAccount = () =>
      lockAccountRowMock.mockImplementation(async ({ accountId }) => ({
        id: accountId,
        type: ACCOUNT_TYPES.lunchflow,
        seamBalance: Money.fromDecimal(1200),
        externalData: { bankConnection: { linkedAt: new Date().toISOString(), linkingStrategy: 'forward-only' } },
      }));

    it('rebuilds its history once, after the delete, instead of reversing the absorb', async () => {
      mockRows(2);
      mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
      effectsFindAllMock.mockResolvedValue([
        { accountId: 'acc-1', absorbedAmount: Money.fromDecimal(15), createdByImport: false },
      ]);
      mockSeamAccount();

      await deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID });

      expect(revalueMock.mock.calls).toEqual([[{ accountId: 'acc-1' }]]);
      expect(bulkDeleteMock.mock.invocationCallOrder[0]!).toBeLessThan(revalueMock.mock.invocationCallOrder[0]!);
      expect(absorbMock).not.toHaveBeenCalled();
    });

    it('queues an oversized batch holding rows dated from the seam on', async () => {
      findWithFiltersMock.mockResolvedValue(
        Array.from({ length: 101 }, (_, i) => ({ id: `tx-${i}`, accountId: 'acc-1', time: new Date() })),
      );
      mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
      mockSeamAccount();

      await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).rejects.toBeInstanceOf(
        ImportBatchTooLargeError,
      );

      expect(bulkDeleteMock).not.toHaveBeenCalled();
    });

    it('fails the undo when the rebuild fails', async () => {
      mockRows(2);
      const batch = mockBatch({ importedAt: new Date(Date.now() - HOUR_MS), finishedAt: new Date() });
      mockSeamAccount();
      revalueMock.mockRejectedValueOnce(new Error('rebuild failed'));

      await expect(deleteImportBatch({ userId: USER_ID, batchId: BATCH_ID })).rejects.toThrow('rebuild failed');

      expect(batch.destroy).not.toHaveBeenCalled();
    });
  });
});
