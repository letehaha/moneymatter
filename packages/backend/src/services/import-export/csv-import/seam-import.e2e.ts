import {
  ACCOUNT_TYPES,
  AccountOptionValue,
  type AccountMappingConfig,
  CategoryOptionValue,
  type ColumnMappingConfig,
  CurrencyOptionValue,
  type RecordId,
  TRANSACTION_TYPES,
  TransactionTypeOptionValue,
} from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { expectCsvImportCompleted, waitForCsvImportCompletion } from '@tests/helpers/import-export';
import { addDays, addHours, format, startOfDay, subDays } from 'date-fns';

const TODAY = startOfDay(new Date());
const TODAY_KEY = format(TODAY, 'yyyy-MM-dd');
const dayKey = ({ daysAgo }: { daysAgo: number }) => format(subDays(TODAY, daysAgo), 'yyyy-MM-dd');

type BalanceRows = Awaited<ReturnType<typeof helpers.getBalanceHistory<true>>>;
type CsvRow = { date: string; amount: number; type: 'income' | 'expense'; description?: string; account?: string };

const chartCents = ({ rows }: { rows: BalanceRows }) =>
  Array.from({ length: 14 }, (_, index) => helpers.balanceCentsOn({ rows, date: subDays(addDays(TODAY, 1), index) }));

const createAccount = async ({ currencyCode = 'USD', name = 'Manual account' } = {}) =>
  helpers.createAccount({
    payload: helpers.buildAccountPayload({ name, currencyCode, initialBalance: 1000 }),
    raw: true,
  });

const createManualRow = async ({ accountId, amount, date }: { accountId: RecordId; amount: number; date: string }) => {
  const [category] = await helpers.getCategoriesList();
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId,
      categoryId: category!.id as RecordId,
      amount,
      transactionType: TRANSACTION_TYPES.expense,
      time: addHours(new Date(`${date}T00:00:00.000Z`), 12).toISOString(),
      note: 'Manual row',
    }),
    raw: true,
  });
  return tx!;
};

const buildCsv = ({ rows, currencyCode }: { rows: CsvRow[]; currencyCode: string }) =>
  [
    'Date,Amount,Description,Account,Currency,Type',
    ...rows.map(
      (row, index) =>
        `${row.date},${row.amount.toFixed(2)},${row.description ?? `Row ${index}`},${row.account ?? 'A'},${currencyCode},${row.type}`,
    ),
  ].join('\n');

const COLUMN_MAPPING: ColumnMappingConfig = {
  date: 'Date',
  dateFieldOrder: 'month-first',
  amount: 'Amount',
  description: 'Description',
  category: { option: CategoryOptionValue.mapDataSourceColumn, columnName: 'Category' },
  currency: { option: CurrencyOptionValue.dataSourceColumn, columnName: 'Currency' },
  transactionType: {
    option: TransactionTypeOptionValue.dataSourceColumn,
    columnName: 'Type',
    incomeValues: ['income'],
    expenseValues: ['expense'],
  },
  account: { option: AccountOptionValue.dataSourceColumn, columnName: 'Account' },
};

const detectCsv = ({
  rows,
  accountMapping,
  currencyCode = 'USD',
}: {
  rows: CsvRow[];
  accountMapping: AccountMappingConfig;
  currencyCode?: string;
}) =>
  helpers.detectDuplicates({
    payload: {
      fileContent: buildCsv({ rows, currencyCode }),
      delimiter: ',',
      columnMapping: COLUMN_MAPPING,
      accountMapping,
      categoryMapping: {},
    },
    raw: true,
  });

const executeCsv = async ({
  rows,
  accountMapping,
  currencyCode = 'USD',
  recalculateBalance,
  skipDuplicateIndices = [],
}: {
  rows: CsvRow[];
  accountMapping: AccountMappingConfig;
  currencyCode?: string;
  recalculateBalance?: boolean;
  skipDuplicateIndices?: number[];
}) => {
  const { jobId } = await helpers.executeImport({
    payload: {
      fileContent: buildCsv({ rows, currencyCode }),
      delimiter: ',',
      columnMapping: COLUMN_MAPPING,
      accountMapping,
      categoryMapping: {},
      skipDuplicateIndices,
      recalculateBalance,
    },
    raw: true,
  });
  return waitForCsvImportCompletion({ jobId, timeoutMs: 120_000 });
};

const importInto = async (params: Parameters<typeof executeCsv>[0]) => {
  const progress = await executeCsv(params);
  expectCsvImportCompleted(progress);
  return progress.summary;
};

const SPANNING_ROWS: CsvRow[] = [
  { date: dayKey({ daysAgo: 8 }), amount: 40, type: 'expense' },
  { date: dayKey({ daysAgo: 6 }), amount: 15, type: 'income' },
  { date: dayKey({ daysAgo: 3 }), amount: 25, type: 'expense' },
  { date: TODAY_KEY, amount: 7, type: 'expense' },
  { date: format(addDays(TODAY, 1), 'yyyy-MM-dd'), amount: 9, type: 'income' },
];

describe('CSV import into an account with a bank seam', () => {
  it('imports the rows on both sides of the seam, only the ones before it reshape the history, and an account unlinked after the review takes them as a manual account', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const account = await helpers.createSeamAccount();
        const before = await helpers.snapshotSeamAccount({ accountId: account.id });
        const accountMapping: AccountMappingConfig = { A: { action: 'link-existing', accountId: account.id } };

        const preview = await detectCsv({ rows: SPANNING_ROWS, accountMapping });
        expect(preview.validRows).toHaveLength(SPANNING_ROWS.length);
        expect(preview.duplicates).toEqual([]);

        const summary = await importInto({ rows: SPANNING_ROWS, accountMapping });

        expect(summary.imported).toBe(SPANNING_ROWS.length);
        expect(summary.errors).toEqual([]);
        expect(summary.accountBalanceChanges).toEqual([
          expect.objectContaining({
            accountId: account.id,
            balanceBefore: 1200,
            balanceAfter: 1200,
            delta: 0,
            movedCount: 0,
            historicalCount: SPANNING_ROWS.length,
            isNewAccount: false,
          }),
        ]);

        const created = await helpers.getTransactions({ batchId: summary.batchId, raw: true });
        expect(created).toHaveLength(SPANNING_ROWS.length);
        expect(created.every((tx) => tx.accountType === ACCOUNT_TYPES.system)).toBe(true);
        expect(created.filter((tx) => helpers.dateKey({ date: tx.time }) < TODAY_KEY)).toHaveLength(3);

        await helpers.expectImportOnlyMovedOpening({
          accountId: account.id,
          before,
          shift: helpers.SPANNING_PRE_SEAM_NET_OUT,
        });

        const fromSeamRows = SPANNING_ROWS.slice(3);
        const fromSeamBefore = await helpers.snapshotSeamAccount({ accountId: account.id });
        const fromSeamPreview = await detectCsv({ rows: fromSeamRows, accountMapping });
        expect(fromSeamPreview.validRows).toHaveLength(2);

        for (const recalculateBalance of [false, true]) {
          const fromSeamSummary = await importInto({ rows: fromSeamRows, accountMapping, recalculateBalance });
          expect({ recalculateBalance, imported: fromSeamSummary.imported }).toEqual({
            recalculateBalance,
            imported: 2,
          });
          expect(await helpers.getTransactions({ batchId: fromSeamSummary.batchId, raw: true })).toHaveLength(2);
          expect(await helpers.snapshotSeamAccount({ accountId: account.id })).toEqual(fromSeamBefore);
        }

        await detectCsv({ rows: SPANNING_ROWS, accountMapping });
        const unlinked = await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: false });
        expect(unlinked.statusCode).toBe(200);
        const manualBefore = await helpers.readAccount({ accountId: account.id });

        const manualSummary = await importInto({ rows: SPANNING_ROWS, accountMapping });
        expect(manualSummary.imported).toBe(SPANNING_ROWS.length);
        // Every row nets −48 into the opening balance, the ones from the old seam on included.
        const manualAfter = await helpers.readAccount({ accountId: account.id });
        expect(manualAfter.currentBalance).toBe(manualBefore.currentBalance);
        expect(manualAfter.initialBalance).toBe(manualBefore.initialBalance + 48);
      },
    });
  });

  it('detects duplicates of pre-seam rows like on a manual account, and flags file rows a few local days off the bank rows synced from the seam on, one to one and nearest first', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const account = await helpers.createSeamAccount();
        const accountMapping: AccountMappingConfig = { A: { action: 'link-existing', accountId: account.id } };
        const rows: CsvRow[] = [
          { date: dayKey({ daysAgo: 10 }), amount: 100, type: 'expense', description: 'Manual row' },
          { date: dayKey({ daysAgo: 4 }), amount: 30, type: 'expense' },
        ];

        const preview = await detectCsv({ rows, accountMapping });
        expect(preview.duplicates.map((match) => match.rowIndex)).toEqual([preview.validRows[0]!.rowIndex]);

        const before = await helpers.snapshotSeamAccount({ accountId: account.id });
        const summary = await importInto({
          rows,
          accountMapping,
          skipDuplicateIndices: preview.duplicates.map((match) => match.rowIndex),
        });

        expect(summary.imported).toBe(1);
        expect(summary.skipped).toBe(1);
        await helpers.expectImportOnlyMovedOpening({ accountId: account.id, before, shift: 30 });

        // A manual account still matches on the same day only, every file row on its own.
        const manualAccount = await createAccount({ name: 'Wallet' });
        await createManualRow({ accountId: manualAccount.id, amount: 30, date: dayKey({ daysAgo: 5 }) });
        const manualPreview = await detectCsv({
          rows: [5, 6, 5].map((daysAgo) => ({ date: dayKey({ daysAgo }), amount: 30, type: 'expense' as const })),
          accountMapping: { A: { action: 'link-existing', accountId: manualAccount.id } },
        });
        expect(manualPreview.duplicates.map((match) => match.rowIndex).toSorted()).toEqual(
          [0, 2].map((index) => manualPreview.validRows[index]!.rowIndex),
        );

        const bankRowAt = ({ daysAgo, amount }: { daysAgo: number; amount: number }) => ({
          time: `${dayKey({ daysAgo })}T12:00:00.000Z`,
          amount,
        });
        // Kyiv is UTC+2 or UTC+3: 22:30Z falls early on the next local day, 20:30Z late on the same one.
        const kyivBankRows = [
          { time: `${dayKey({ daysAgo: 1 })}T20:30:00.000Z`, amount: -71 },
          { time: `${dayKey({ daysAgo: 2 })}T22:30:00.000Z`, amount: -72 },
          { time: `${dayKey({ daysAgo: 3 })}T20:30:00.000Z`, amount: -73 },
        ];
        const { account: bankAccount } = await helpers.createSeamAccountWithBankRows({
          seamDayKey: dayKey({ daysAgo: 10 }),
          bankRows: [
            bankRowAt({ daysAgo: 5, amount: -30 }),
            bankRowAt({ daysAgo: 3, amount: -45 }),
            bankRowAt({ daysAgo: 9, amount: -60 }),
            bankRowAt({ daysAgo: 1, amount: -20 }),
            ...kyivBankRows,
          ],
          externalAccountId: '1002',
        });
        const bankMapping: AccountMappingConfig = { A: { action: 'link-existing', accountId: bankAccount.id } };
        const bankFileRows: CsvRow[] = [
          // Two days off the −30 bank row, which goes to the same-day row below.
          { date: dayKey({ daysAgo: 7 }), amount: 30, type: 'expense' },
          { date: dayKey({ daysAgo: 5 }), amount: 30, type: 'expense' },
          { date: dayKey({ daysAgo: 4 }), amount: 45, type: 'expense' },
          // Before the seam: never the −60 bank row from the seam on.
          { date: dayKey({ daysAgo: 11 }), amount: 60, type: 'expense' },
          { date: dayKey({ daysAgo: 2 }), amount: 20, type: 'expense' },
          { date: dayKey({ daysAgo: 2 }), amount: 20, type: 'expense' },
          { date: dayKey({ daysAgo: 4 }), amount: 45, type: 'income' },
        ];

        const bankPreview = await detectCsv({ rows: bankFileRows, accountMapping: bankMapping });
        const rowIndexOf = ({ index }: { index: number }) => bankPreview.validRows[index]!.rowIndex;
        expect(
          bankPreview.duplicates
            .map((match) => ({
              rowIndex: match.rowIndex,
              matchType: match.matchType,
              bankDay: match.existingTransaction.date,
              amount: match.existingTransaction.amount,
            }))
            .toSorted((a, b) => a.rowIndex - b.rowIndex),
        ).toEqual([
          { rowIndex: rowIndexOf({ index: 1 }), matchType: 'exact', bankDay: dayKey({ daysAgo: 5 }), amount: 30 },
          { rowIndex: rowIndexOf({ index: 2 }), matchType: 'fuzzy', bankDay: dayKey({ daysAgo: 3 }), amount: 45 },
          { rowIndex: rowIndexOf({ index: 4 }), matchType: 'fuzzy', bankDay: dayKey({ daysAgo: 1 }), amount: 20 },
        ]);

        // The user imports the 45 row anyway.
        const bankSummary = await importInto({
          rows: bankFileRows,
          accountMapping: bankMapping,
          skipDuplicateIndices: [rowIndexOf({ index: 1 }), rowIndexOf({ index: 4 })],
        });
        expect({ imported: bankSummary.imported, skipped: bankSummary.skipped }).toEqual({ imported: 5, skipped: 2 });
        const created = await helpers.getTransactions({ batchId: bankSummary.batchId, raw: true });
        expect(created.map((tx) => tx.note).toSorted()).toEqual(['Row 0', 'Row 2', 'Row 3', 'Row 5', 'Row 6']);

        const kyivAmounts = kyivBankRows.map((row) => -row.amount);
        expect(
          (await helpers.getTransactions({ accountIds: [bankAccount.id], limit: 100, raw: true }))
            .filter((tx) => kyivAmounts.includes(Number(tx.amount)))
            .map((tx) => new Date(tx.time).toISOString())
            .toSorted(),
        ).toEqual(kyivBankRows.map((row) => row.time).toSorted());

        // The week window and the exact match count local days: UTC days would flip all three outcomes.
        await helpers.patchUserSettings({ patch: { timezone: 'Europe/Kyiv' } });
        const kyivPreview = await detectCsv({
          rows: [
            { date: `${dayKey({ daysAgo: 9 })}T22:30:00.000Z`, amount: 71, type: 'expense' },
            { date: `${dayKey({ daysAgo: 9 })}T20:30:00.000Z`, amount: 72, type: 'expense' },
            { date: `${dayKey({ daysAgo: 4 })}T22:30:00.000Z`, amount: 73, type: 'expense' },
          ],
          accountMapping: bankMapping,
        });
        const kyivRowIndexOf = ({ index }: { index: number }) => kyivPreview.validRows[index]!.rowIndex;
        expect(
          kyivPreview.duplicates
            .map((match) => ({
              rowIndex: match.rowIndex,
              matchType: match.matchType,
              confidence: match.confidence,
              bankDay: match.existingTransaction.date,
            }))
            .toSorted((a, b) => a.rowIndex - b.rowIndex),
        ).toEqual([
          {
            rowIndex: kyivRowIndexOf({ index: 0 }),
            matchType: 'fuzzy',
            confidence: 70,
            bankDay: dayKey({ daysAgo: 1 }),
          },
          {
            rowIndex: kyivRowIndexOf({ index: 2 }),
            matchType: 'exact',
            confidence: 100,
            bankDay: dayKey({ daysAgo: 3 }),
          },
        ]);
      },
    });
  });

  it('ignores recalculateBalance for the seam account and applies it to a manual account in the same file', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const seamAccount = await helpers.createSeamAccount();
        const manualAccount = await createAccount({ name: 'Wallet' });
        await createManualRow({ accountId: manualAccount.id, amount: 10, date: dayKey({ daysAgo: 5 }) });
        const seamBefore = await helpers.snapshotSeamAccount({ accountId: seamAccount.id });
        const manualBefore = await helpers.readAccount({ accountId: manualAccount.id });

        const summary = await importInto({
          rows: [
            { date: dayKey({ daysAgo: 7 }), amount: 20, type: 'expense', account: 'A' },
            { date: dayKey({ daysAgo: 1 }), amount: 5, type: 'expense', account: 'A' },
            { date: dayKey({ daysAgo: 1 }), amount: 30, type: 'expense', account: 'B' },
          ],
          accountMapping: {
            A: { action: 'link-existing', accountId: seamAccount.id },
            B: { action: 'link-existing', accountId: manualAccount.id },
          },
          recalculateBalance: true,
        });

        expect(summary.imported).toBe(3);
        await helpers.expectImportOnlyMovedOpening({ accountId: seamAccount.id, before: seamBefore, shift: 25 });
        expect((await helpers.readAccount({ accountId: manualAccount.id })).currentBalance).toBe(
          Number(manualBefore.currentBalance) - 30,
        );
        expect(summary.accountBalanceChanges).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ accountId: seamAccount.id, delta: 0, historicalCount: 2 }),
            expect.objectContaining({ accountId: manualAccount.id, delta: -30, movedCount: 1 }),
          ]),
        );

        const undone = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
        expect(undone.deletedCount).toBe(3);
        const manualAfterUndo = await helpers.readAccount({ accountId: manualAccount.id });
        expect(manualAfterUndo.currentBalance).toBe(990);
        expect(manualAfterUndo.initialBalance).toBe(1000);
        expect(await helpers.snapshotSeamAccount({ accountId: seamAccount.id })).toEqual(seamBefore);
      },
    });
  });

  it('moves only the opening balance of a foreign-currency account', async () => {
    const seededDays = Array.from({ length: 14 }, (_, daysAgo) => subDays(TODAY, daysAgo));
    try {
      // 0.5 EUR per USD: every EUR amount converts to exactly twice as many USD.
      for (const date of seededDays) {
        await helpers.seedUsdExchangeRates({ date, ratesPerUsd: { EUR: 0.5 } });
      }

      await helpers.asBaseCurrencyUser({
        currencyCode: 'USD',
        fn: async () => {
          const account = await helpers.createSeamAccount({ currencyCode: 'EUR' });
          const before = await helpers.snapshotSeamAccount({ accountId: account.id });
          expect(before.account.initialBalance).toBe(1300);
          expect(before.account.refInitialBalance).toBe(2600);

          const summary = await importInto({
            rows: SPANNING_ROWS,
            currencyCode: 'EUR',
            accountMapping: { A: { action: 'link-existing', accountId: account.id } },
          });

          expect(summary.imported).toBe(SPANNING_ROWS.length);
          const after = await helpers.expectImportOnlyMovedOpening({
            accountId: account.id,
            before,
            shift: helpers.SPANNING_PRE_SEAM_NET_OUT,
          });
          expect(after.account.refInitialBalance).toBe(2700);
          expect(after.account.refCurrentBalance).toBe(before.account.refCurrentBalance);
        },
      });
    } finally {
      await helpers.clearExchangeRatesForDates({ dates: seededDays });
    }
  });

  it('imports every row when the whole file goes to the seam account without an account column', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const account = await helpers.createSeamAccount();
        const before = await helpers.snapshotSeamAccount({ accountId: account.id });
        const fileContent = [
          'Date,Amount,Description,Currency,Type',
          ...SPANNING_ROWS.map((row, index) => `${row.date},${row.amount.toFixed(2)},Row ${index},USD,${row.type}`),
        ].join('\n');
        const request = {
          fileContent,
          delimiter: ',',
          columnMapping: {
            ...COLUMN_MAPPING,
            account: { option: AccountOptionValue.existingAccount, accountId: account.id },
          } satisfies ColumnMappingConfig,
          accountMapping: {},
          categoryMapping: {},
        };

        const preview = await helpers.detectDuplicates({ payload: request, raw: true });
        expect(preview.validRows).toHaveLength(SPANNING_ROWS.length);

        const { jobId } = await helpers.executeImport({
          payload: { ...request, skipDuplicateIndices: [] },
          raw: true,
        });
        const progress = await waitForCsvImportCompletion({ jobId, timeoutMs: 120_000 });
        expectCsvImportCompleted(progress);

        expect(progress.summary.imported).toBe(SPANNING_ROWS.length);
        const after = await helpers.expectImportOnlyMovedOpening({
          accountId: account.id,
          before,
          shift: helpers.SPANNING_PRE_SEAM_NET_OUT,
        });
        expect(after.account.currentBalance).toBe(1200);
      },
    });
  });

  it('lets both importers into any bank account, and refuses both while its first sync is pending', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const providerAccount = await helpers.createAccount({
          payload: helpers.buildAccountPayload({
            name: 'Monobank card',
            currencyCode: 'USD',
            type: ACCOUNT_TYPES.monobank,
          }),
          raw: true,
        });
        const seamAccount = await helpers.createSeamAccount();
        const coffee = {
          date: `${dayKey({ daysAgo: 4 })} 10:00:00`,
          description: 'Coffee',
          amount: 5,
          type: 'expense' as const,
        };
        const statement = await helpers.statementExecuteImportAndWait({
          payload: { accountId: seamAccount.id, transactions: [coffee], skipIndices: [] },
        });
        expect(statement.imported).toBe(1);

        await helpers.dropSeam({ accountId: seamAccount.id });
        const tea = await helpers.statementExecuteImportAndWait({
          payload: { accountId: seamAccount.id, transactions: [{ ...coffee, description: 'Tea' }], skipIndices: [] },
        });
        expect(tea.imported).toBe(1);

        for (const accountId of [providerAccount.id, seamAccount.id]) {
          const before = await helpers.readAccount({ accountId });
          const summary = await importInto({
            rows: SPANNING_ROWS,
            accountMapping: { A: { action: 'link-existing', accountId } },
          });
          expect(summary.imported).toBe(SPANNING_ROWS.length);
          expect(await helpers.readAccount({ accountId })).toEqual(before);
        }

        await helpers.markFirstSyncPending({ accountId: seamAccount.id });
        const pending = await helpers.snapshotSeamAccount({ accountId: seamAccount.id });
        const { jobId } = await helpers.statementExecuteImport({
          payload: { accountId: seamAccount.id, transactions: [{ ...coffee, description: 'Juice' }], skipIndices: [] },
          raw: true,
        });
        const statementProgress = await helpers.waitForStatementImportCompletion({ jobId });
        expect(statementProgress.status).toBe('failed');
        if (statementProgress.status !== 'failed') throw new Error('unreachable');
        const pendingFailure = { code: 'target-first-sync-pending', params: { account: seamAccount.name } };
        expect(statementProgress.failure).toEqual(pendingFailure);
        const progress = await executeCsv({
          rows: SPANNING_ROWS,
          accountMapping: { A: { action: 'link-existing', accountId: seamAccount.id } },
        });
        expect(progress.status).toBe('failed');
        if (progress.status !== 'failed') throw new Error('unreachable');
        expect(progress.failure).toEqual(pendingFailure);
        expect(await helpers.snapshotSeamAccount({ accountId: seamAccount.id })).toEqual(pending);

        expect(await helpers.getTransactions({ accountIds: [providerAccount.id], raw: true })).toHaveLength(
          SPANNING_ROWS.length,
        );
        const seamRows = await helpers.getTransactions({ accountIds: [seamAccount.id], raw: true });
        expect(
          seamRows
            .filter((tx) => !tx.note?.startsWith('Row '))
            .map((tx) => tx.note)
            .toSorted(),
        ).toEqual(['Coffee', 'Manual row', 'Tea']);
        expect(seamRows).toHaveLength(3 + SPANNING_ROWS.length);
      },
    });
  });
});

/** Deletes the −40 row and turns the +15 row into +20: the batch now nets −5. */
const reshapeBatchRows = async ({ batchId }: { batchId: string }) => {
  const rows = await helpers.getTransactions({ batchId, raw: true });
  const expense40 = rows.find((tx) => Number(tx.amount) === 40)!;
  const income15 = rows.find((tx) => Number(tx.amount) === 15)!;
  expect((await helpers.deleteTransaction({ id: expense40.id })).statusCode).toBe(200);
  await helpers.updateTransaction({ id: income15.id, payload: { amount: 20 }, raw: true });
};
const RESHAPED_BATCH_NET = -5;

describe('Undoing a CSV import on an account with a bank seam', () => {
  it('returns every balance to its pre-import value while still linked, and after an unlink keeps the current balance and ends as if never imported, rows reshaped or not', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const account = await helpers.createSeamAccount();
        const before = await helpers.snapshotSeamAccount({ accountId: account.id });
        const accountMapping: AccountMappingConfig = { A: { action: 'link-existing', accountId: account.id } };
        const linkedSummary = await importInto({ rows: SPANNING_ROWS, accountMapping });

        const linkedResult = await helpers.deleteImportBatch({ batchId: linkedSummary.batchId, raw: true });
        expect(linkedResult.deletedCount).toBe(SPANNING_ROWS.length);

        const restored = await helpers.snapshotSeamAccount({ accountId: account.id });
        expect(restored.account).toEqual(before.account);
        expect(restored.history).toEqual(before.history);

        const summary = await importInto({ rows: SPANNING_ROWS.slice(0, 3), accountMapping });
        await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });
        const unlinked = await helpers.snapshotSeamAccount({ accountId: account.id });

        const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
        expect(result.deletedCount).toBe(3);

        const after = await helpers.snapshotSeamAccount({ accountId: account.id });
        expect(after.account.currentBalance).toBe(unlinked.account.currentBalance);
        expect(after.account.initialBalance).toBe(before.account.initialBalance);
        expect(after.account.refInitialBalance).toBe(before.account.refInitialBalance);
        expect(chartCents({ rows: after.history })).toEqual(chartCents({ rows: before.history }));

        const reshapedAccount = await createAccount({ name: 'Reshaped account' });
        await createManualRow({ accountId: reshapedAccount.id, amount: 100, date: dayKey({ daysAgo: 10 }) });
        await helpers.linkToLunchFlow({ accountId: reshapedAccount.id, externalAccountId: '1002' });
        const reshapedBefore = await helpers.snapshotSeamAccount({ accountId: reshapedAccount.id });
        const reshapedSummary = await importInto({
          rows: SPANNING_ROWS.slice(0, 3),
          accountMapping: { A: { action: 'link-existing', accountId: reshapedAccount.id } },
        });
        await reshapeBatchRows({ batchId: reshapedSummary.batchId });
        await helpers.unlinkAccountFromBankConnection({ id: reshapedAccount.id, raw: true });
        const reshapedUnlinked = await helpers.snapshotSeamAccount({ accountId: reshapedAccount.id });

        await helpers.deleteImportBatch({ batchId: reshapedSummary.batchId, raw: true });

        const reshapedAfter = await helpers.snapshotSeamAccount({ accountId: reshapedAccount.id });
        expect(reshapedAfter.account.currentBalance).toBe(reshapedUnlinked.account.currentBalance);
        expect(reshapedAfter.account.initialBalance).toBe(reshapedBefore.account.initialBalance);
        expect(reshapedAfter.account.refInitialBalance).toBe(reshapedBefore.account.refInitialBalance);
        expect(chartCents({ rows: reshapedAfter.history })).toEqual(chartCents({ rows: reshapedBefore.history }));
      },
    });
  });

  it('undoes a batch imported while the account was manual once it has a seam, rows on or after the link day included, ends as if never imported when reshaped while linked, then unlinked, and on a bank account without a seam, refusing while its first sync is pending', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const reshapedAccount = await createAccount({ name: 'Reshaped account' });
        await createManualRow({ accountId: reshapedAccount.id, amount: 100, date: dayKey({ daysAgo: 10 }) });
        const reshapedSummary = await importInto({
          rows: SPANNING_ROWS.slice(0, 3),
          accountMapping: { A: { action: 'link-existing', accountId: reshapedAccount.id } },
        });
        await helpers.linkToLunchFlow({ accountId: reshapedAccount.id });
        await reshapeBatchRows({ batchId: reshapedSummary.batchId });
        // The unlink frees external account 1001 for the next link.
        await helpers.unlinkAccountFromBankConnection({ id: reshapedAccount.id, raw: true });
        const reshapedUnlinked = await helpers.snapshotSeamAccount({ accountId: reshapedAccount.id });

        await helpers.deleteImportBatch({ batchId: reshapedSummary.batchId, raw: true });

        const reshapedAfter = await helpers.snapshotSeamAccount({ accountId: reshapedAccount.id });
        expect(reshapedAfter.account.currentBalance).toBe(reshapedUnlinked.account.currentBalance);
        expect(reshapedAfter.account.initialBalance).toBe(reshapedUnlinked.account.initialBalance + RESHAPED_BATCH_NET);

        const account = await createAccount();
        await createManualRow({ accountId: account.id, amount: 100, date: dayKey({ daysAgo: 10 }) });
        const summary = await importInto({
          rows: SPANNING_ROWS.slice(0, 3),
          accountMapping: { A: { action: 'link-existing', accountId: account.id } },
        });
        await helpers.linkToLunchFlow({ accountId: account.id });
        const linked = await helpers.snapshotSeamAccount({ accountId: account.id });

        const result = await helpers.deleteImportBatch({ batchId: summary.batchId, raw: true });
        expect(result.deletedCount).toBe(3);

        await helpers.expectImportOnlyMovedOpening({
          accountId: account.id,
          before: linked,
          shift: -helpers.SPANNING_PRE_SEAM_NET_OUT,
        });

        const spanningAccount = await createAccount({ name: 'Spanning account' });
        const spanningSummary = await importInto({
          rows: SPANNING_ROWS,
          accountMapping: { A: { action: 'link-existing', accountId: spanningAccount.id } },
        });
        await helpers.linkToLunchFlow({ accountId: spanningAccount.id, externalAccountId: '1002' });
        const spanningLinked = await helpers.snapshotSeamAccount({ accountId: spanningAccount.id });

        const spanningResult = await helpers.deleteImportBatch({ batchId: spanningSummary.batchId, raw: true });
        expect(spanningResult.deletedCount).toBe(SPANNING_ROWS.length);
        expect(await helpers.getTransactions({ batchId: spanningSummary.batchId, raw: true })).toEqual([]);
        await helpers.expectImportOnlyMovedOpening({
          accountId: spanningAccount.id,
          before: spanningLinked,
          shift: -helpers.SPANNING_PRE_SEAM_NET_OUT,
        });
        // The unlink frees external account 1002 for the next link.
        await helpers.unlinkAccountFromBankConnection({ id: spanningAccount.id, raw: true });

        const noSeamAccount = await createAccount({ name: 'No seam account' });
        const noSeamMapping: AccountMappingConfig = { A: { action: 'link-existing', accountId: noSeamAccount.id } };
        const manualBatch = await importInto({ rows: SPANNING_ROWS.slice(0, 3), accountMapping: noSeamMapping });
        await helpers.linkToLunchFlow({ accountId: noSeamAccount.id, externalAccountId: '1002' });
        await helpers.dropSeam({ accountId: noSeamAccount.id });
        const noSeamLinked = await helpers.snapshotSeamAccount({ accountId: noSeamAccount.id });
        const linkedBatch = await importInto({ rows: SPANNING_ROWS, accountMapping: noSeamMapping });
        expect(await helpers.snapshotSeamAccount({ accountId: noSeamAccount.id })).toEqual(noSeamLinked);

        for (const { batchId } of [manualBatch, linkedBatch]) {
          await helpers.deleteImportBatch({ batchId, raw: true });
          expect(await helpers.getTransactions({ batchId, raw: true })).toEqual([]);
          expect(await helpers.snapshotSeamAccount({ accountId: noSeamAccount.id })).toEqual(noSeamLinked);
        }

        const pendingBatch = await importInto({ rows: SPANNING_ROWS.slice(0, 3), accountMapping: noSeamMapping });
        await helpers.markFirstSyncPending({ accountId: noSeamAccount.id });
        const pending = await helpers.snapshotSeamAccount({ accountId: noSeamAccount.id });
        const response = await helpers.deleteImportBatch({ batchId: pendingBatch.batchId });
        expect(response.statusCode).toBe(ERROR_CODES.ValidationError);
        expect(await helpers.getTransactions({ batchId: pendingBatch.batchId, raw: true })).toHaveLength(3);
        expect(await helpers.snapshotSeamAccount({ accountId: noSeamAccount.id })).toEqual(pending);
      },
    });
  });

  it('undoes an oversized batch in the background with the same result', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const account = await helpers.createSeamAccount();
        const before = await helpers.snapshotSeamAccount({ accountId: account.id });
        const rows: CsvRow[] = Array.from({ length: 1001 }, (_, index) => ({
          date: dayKey({ daysAgo: 2 + (index % 5) }),
          amount: 1 + index * 0.01,
          type: 'expense',
        }));
        const summary = await importInto({
          rows,
          accountMapping: { A: { action: 'link-existing', accountId: account.id } },
        });
        expect(summary.imported).toBe(1001);

        const response = await helpers.deleteImportBatch({ batchId: summary.batchId });
        expect(response.statusCode).toBe(202);
        const status = await helpers.waitForImportBatchDelete({ timeoutMs: 120_000 });
        expect(status).toMatchObject({ state: 'completed', deletedCount: 1001 });

        const after = await helpers.snapshotSeamAccount({ accountId: account.id });
        expect(after.account).toEqual(before.account);
        expect(after.history).toEqual(before.history);
      },
    });
  }, 300_000);
});

describe('Changing the base currency with a seam account', () => {
  it('leaves the native seam state alone and ends consistent with the seam rebuild', async () => {
    await helpers.asBaseCurrencyUser({
      currencyCode: 'USD',
      fn: async () => {
        const account = await helpers.createSeamAccount();
        const nativeBefore = await helpers.readAccount({ accountId: account.id });

        const status = await helpers.changeBaseCurrencyAndWait({ newCurrencyCode: 'EUR' });
        expect(status.state).toBe('completed');

        const changed = await helpers.snapshotSeamAccount({ accountId: account.id });
        expect(changed.account.initialBalance).toBe(nativeBefore.initialBalance);
        expect(changed.account.currentBalance).toBe(nativeBefore.currentBalance);

        const [row] = await helpers.getTransactions({ accountIds: [account.id], raw: true });
        await helpers.updateTransaction({ id: row!.id, payload: { amount: 101 }, raw: true });
        await helpers.updateTransaction({ id: row!.id, payload: { amount: 100 }, raw: true });

        expect(await helpers.snapshotSeamAccount({ accountId: account.id })).toEqual(changed);
      },
    });
  });
});
