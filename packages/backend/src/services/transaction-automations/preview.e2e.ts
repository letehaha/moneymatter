import {
  AccountOptionValue,
  type AutomationConditions,
  CATEGORIZATION_SOURCE,
  CategoryOptionValue,
  CurrencyOptionValue,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  TransactionTypeOptionValue,
  asDecimal,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import type { LunchFlowApiTransaction } from '@services/bank-data-providers/lunchflow/types';
import * as helpers from '@tests/helpers';
import { expectCsvImportCompleted, waitForCsvImportCompletion } from '@tests/helpers/import-export';
import { getLunchFlowBalanceMock, getLunchFlowTransactionsMock } from '@tests/mocks/lunchflow/mock-api';
import { getWalutomatBalancesMock, getWalutomatHistoryMock } from '@tests/mocks/walutomat/mock-api';
import { subDays } from 'date-fns';

const now = new Date();
const daysAgo = (offset: number) => subDays(now, offset);

const bankRow = ({
  amount,
  date,
  description,
}: {
  amount: number;
  date: Date;
  description: string;
}): LunchFlowApiTransaction => ({
  id: `lf-${description}-${date.getTime()}`,
  accountId: 1001,
  amount: asDecimal(amount),
  currency: 'USD',
  date: date.toISOString(),
  merchant: description,
  description,
  isPending: false,
});

/** Synced rows: a non-system account, which is the `sync` half of the eligibility predicate. */
const syncBankRows = async ({ transactions }: { transactions: LunchFlowApiTransaction[] }) => {
  const { connectionId } = await helpers.lunchflow.pair();

  global.mswMockServer.use(
    getLunchFlowTransactionsMock({ response: { transactions, total: transactions.length } }),
    getLunchFlowBalanceMock(),
  );

  const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
  const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: [accounts[0]!.externalId],
    raw: true,
  });

  return { account: syncedAccounts[0]!, connectionId, externalAccountId: accounts[0]!.externalId };
};

/** Imported rows: a system account carrying `externalData.importDetails`, the `import` half. */
const importCsvRows = async ({
  accountId,
  currencyCode,
  rows,
}: {
  accountId: string;
  currencyCode: string;
  rows: { date: string; amount: number; description: string }[];
}) => {
  const { jobId } = await helpers.executeImport({
    payload: {
      fileContent: [
        'Date,Amount,Description,Category,Account,Currency,Type',
        ...rows.map((row) => `${row.date},${row.amount},${row.description},,A,${currencyCode},expense`),
      ].join('\n'),
      delimiter: ',',
      columnMapping: {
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
      },
      accountMapping: { A: { action: 'link-existing', accountId } },
      categoryMapping: {},
      skipDuplicateIndices: [],
    },
    raw: true,
  });

  const progress = await waitForCsvImportCompletion({ jobId });
  expectCsvImportCompleted(progress);

  return progress.summary;
};

const preview = (conditions: AutomationConditions) => helpers.previewAutomation({ payload: { conditions }, raw: true });

describe('POST /automations/preview', () => {
  it('counts matches over the eligible rows and returns the 5 most recent', async () => {
    await syncBankRows({
      transactions: [
        ...Array.from({ length: 7 }, (_, index) =>
          bankRow({ amount: -10 - index, date: daysAgo(index + 1), description: `Uber ride ${index + 1}` }),
        ),
        ...Array.from({ length: 3 }, (_, index) =>
          bankRow({ amount: -20, date: daysAgo(index + 8), description: `Grocery ${index + 1}` }),
        ),
      ],
    });

    const manualAccount = await helpers.createAccount({ raw: true });
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: manualAccount.id, note: 'Uber ride manual' }),
      raw: true,
    });

    const result = await preview({
      match: 'all',
      items: [{ field: 'note', operator: 'contains_any', value: ['uber'] }],
    });

    expect(result.scannedCount).toBe(10);
    expect(result.matchedCount).toBe(7);
    expect(result.matches.map((match) => match.note)).toEqual([
      'Uber ride 1',
      'Uber ride 2',
      'Uber ride 3',
      'Uber ride 4',
      'Uber ride 5',
    ]);
    expect(result.matches[0]).toMatchObject({
      currencyCode: 'USD',
      amount: 10,
      transactionType: TRANSACTION_TYPES.expense,
    });
  });

  it('narrows the scan to the accounts an `all` rule can apply to', async () => {
    await syncBankRows({
      transactions: [
        bankRow({ amount: -10, date: daysAgo(1), description: 'Uber ride' }),
        bankRow({ amount: -20, date: daysAgo(2), description: 'Coffee at the airport' }),
      ],
    });

    const importAccount = await helpers.createAccount({ raw: true });
    await importCsvRows({
      accountId: importAccount.id,
      currencyCode: importAccount.currencyCode,
      rows: [
        { date: '2024-01-15', amount: 10, description: 'Coffee' },
        { date: '2024-01-16', amount: 20, description: 'Lunch' },
      ],
    });

    const result = await preview({
      match: 'all',
      items: [
        { field: 'account', operator: 'in', value: [importAccount.id] },
        { field: 'note', operator: 'contains_any', value: ['coffee'] },
      ],
    });

    expect(result.scannedCount).toBe(2);
    expect(result.matchedCount).toBe(1);
    expect(result.matches.map((match) => match.note)).toEqual(['Coffee']);
    expect(result.matches[0]!.accountId).toBe(importAccount.id);
  });

  it('scans every eligible row under `any` and matches on either item', async () => {
    await syncBankRows({
      transactions: [
        bankRow({ amount: -10, date: daysAgo(1), description: 'Uber ride' }),
        bankRow({ amount: -20, date: daysAgo(2), description: 'Grocery' }),
      ],
    });

    const importAccount = await helpers.createAccount({ raw: true });
    await importCsvRows({
      accountId: importAccount.id,
      currencyCode: importAccount.currencyCode,
      rows: [{ date: '2024-01-15', amount: 10, description: 'Coffee' }],
    });

    const result = await preview({
      match: 'any',
      items: [
        { field: 'note', operator: 'contains_any', value: ['uber'] },
        { field: 'account', operator: 'in', value: [importAccount.id] },
      ],
    });

    expect(result.scannedCount).toBe(3);
    expect(result.matchedCount).toBe(2);
    expect(result.matches.map((match) => match.note)).toEqual(['Uber ride', 'Coffee']);
  });

  it('bounds an amount in transaction currency, filters by a specific one and matches a UTC day', async () => {
    const dates = [daysAgo(1), daysAgo(2), daysAgo(3)];
    await syncBankRows({
      transactions: [
        bankRow({ amount: 150, date: dates[0]!, description: 'Salary top-up' }),
        bankRow({ amount: 50, date: dates[1]!, description: 'Refund' }),
        bankRow({ amount: -200, date: dates[2]!, description: 'Rent' }),
      ],
    });

    const byAmount = await preview({
      match: 'all',
      items: [
        { field: 'transactionType', operator: 'equals', value: TRANSACTION_TYPES.income },
        { field: 'amount', operator: 'gte', value: { min: 100 }, currency: { mode: 'transaction' } },
      ],
    });

    expect(byAmount.scannedCount).toBe(2);
    expect(byAmount.matchedCount).toBe(1);
    expect(byAmount.matches.map((match) => match.note)).toEqual(['Salary top-up']);

    const inUsd = await preview({
      match: 'all',
      items: [{ field: 'amount', operator: 'gte', value: { min: 1 }, currency: { mode: 'specific', code: 'USD' } }],
    });
    const inEur = await preview({
      match: 'all',
      items: [{ field: 'amount', operator: 'gte', value: { min: 1 }, currency: { mode: 'specific', code: 'EUR' } }],
    });

    expect(inUsd.matchedCount).toBe(3);
    expect(inEur).toEqual({ matchedCount: 0, settledCount: 0, scannedCount: 3, matches: [] });

    const targetDay = dates[1]!.getUTCDate();
    const byDay = await preview({
      match: 'all',
      items: [{ field: 'dayOfMonth', operator: 'between', value: { min: targetDay, max: targetDay } }],
    });

    expect(byDay.scannedCount).toBe(3);
    expect(byDay.matchedCount).toBe(1);
    expect(byDay.matches.map((match) => match.note)).toEqual(['Refund']);
  }, 20000);

  it('still scans synced rows after the account was unlinked and relinked, to the same provider or another', async () => {
    const { account, connectionId, externalAccountId } = await syncBankRows({
      transactions: [bankRow({ amount: -10, date: daysAgo(1), description: 'Survivor' })],
    });
    const previewAccount = () =>
      preview({ match: 'all', items: [{ field: 'account', operator: 'in', value: [account.id] }] });

    await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });
    expect((await previewAccount()).scannedCount).toBe(0);

    await helpers.linkAccountToBankConnection({ id: account.id, connectionId, externalAccountId, raw: true });
    const sameProvider = await previewAccount();
    expect({ scanned: sameProvider.scannedCount, matched: sameProvider.matchedCount }).toEqual({
      scanned: 1,
      matched: 1,
    });

    // Another provider leaves the old rows `system`, marked only by `originalSource`.
    await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });
    global.mswMockServer.use(getWalutomatBalancesMock(), getWalutomatHistoryMock({ response: [] }));
    const { connectionId: walutomatConnectionId } = await helpers.walutomat.pair();
    await helpers.linkAccountToBankConnection({
      id: account.id,
      connectionId: walutomatConnectionId,
      externalAccountId: 'wallet-usd',
      raw: true,
    });
    await helpers.bankDataProviders.waitForAccountsSyncToSettle();
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: account.id, note: 'Typed after the relink' }),
      raw: true,
    });

    const otherProvider = await previewAccount();
    expect(otherProvider.scannedCount).toBe(1);
    expect(otherProvider.matches.map((match) => match.note)).toEqual(['Survivor']);
  });

  it('returns zeros for a user with no eligible rows and rejects an empty condition list', async () => {
    const result = await preview({
      match: 'all',
      items: [{ field: 'note', operator: 'contains_any', value: ['uber'] }],
    });

    expect(result).toEqual({ matchedCount: 0, settledCount: 0, scannedCount: 0, matches: [] });

    const response = await helpers.previewAutomation({ payload: { conditions: { match: 'all', items: [] } } });

    expect(response.statusCode).toBe(422);
  });

  it('scans the synced and imported rows only, skipping manual, planned, transfer and adjustment rows', async () => {
    const { account: bankAccount } = await syncBankRows({
      transactions: [
        bankRow({ amount: -10, date: daysAgo(1), description: 'Synced one' }),
        bankRow({ amount: -20, date: daysAgo(2), description: 'Synced two' }),
        bankRow({ amount: -30, date: daysAgo(3), description: 'Synced three' }),
      ],
    });

    const systemAccount = await helpers.createAccount({ raw: true });
    const transferTarget = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ name: 'transfer target' }),
      raw: true,
    });

    await importCsvRows({
      accountId: systemAccount.id,
      currencyCode: systemAccount.currencyCode,
      rows: [
        { date: '2024-01-15', amount: 10, description: 'Imported one' },
        { date: '2024-01-16', amount: 20, description: 'Imported two' },
      ],
    });

    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: systemAccount.id, note: 'Manual' }),
      raw: true,
    });
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: bankAccount.id, note: 'Manual on a bank account' }),
      raw: true,
    });
    await helpers.createPlannedTransaction({
      payload: { accountId: systemAccount.id, note: 'Planned', time: daysAgo(20).toISOString() },
      raw: true,
    });
    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({ accountId: systemAccount.id, amount: 5000, note: 'Transfer' }),
        transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        destinationAmount: 5000,
        destinationAccountId: transferTarget.id,
      },
      raw: true,
    });
    await helpers.balanceAdjustment({ id: systemAccount.id, payload: { targetBalance: asDecimal(999) }, raw: true });

    const result = await preview({
      match: 'all',
      items: [{ field: 'dayOfMonth', operator: 'between', value: { min: 1, max: 31 } }],
    });

    expect(result.scannedCount).toBe(5);
    expect(result.matchedCount).toBe(5);
    expect(result.matches.map((match) => match.note)).toEqual([
      'Synced one',
      'Synced two',
      'Synced three',
      'Imported two',
      'Imported one',
    ]);
  });

  it('hides a saved rule match that already carries its result and lists it again once the rule changes', async () => {
    const category = await helpers.addCustomCategory({ name: 'Rides', color: '#111111', raw: true });
    const other = await helpers.addCustomCategory({ name: 'Taxi', color: '#222222', raw: true });
    const rule = await helpers.createAutomation({
      payload: {
        name: 'Uber is transport',
        conditions: { match: 'all', items: [{ field: 'note', operator: 'contains_any', value: ['uber'] }] },
        actions: [{ type: 'set_category', categoryId: category.id as RecordId }],
      },
      raw: true,
    });

    await syncBankRows({
      transactions: [
        bankRow({ amount: -10, date: daysAgo(1), description: 'Uber ride' }),
        bankRow({ amount: -20, date: daysAgo(2), description: 'Grocery' }),
      ],
    });

    expect(await helpers.previewAutomation({ payload: { automationId: rule.id }, raw: true })).toMatchObject({
      matchedCount: 0,
      settledCount: 1,
      scannedCount: 2,
      matches: [],
    });

    await helpers.updateAutomation({
      id: rule.id,
      payload: { actions: [{ type: 'set_category', categoryId: other.id as RecordId }] },
      raw: true,
    });

    const result = await helpers.previewAutomation({ payload: { automationId: rule.id }, raw: true });

    expect(result).toMatchObject({ matchedCount: 1, scannedCount: 2 });
    expect(result.matches[0]).toMatchObject({
      note: 'Uber ride',
      categoryId: category.id,
      categorizationMeta: { source: CATEGORIZATION_SOURCE.userRule, ruleId: rule.id },
    });
  });

  it('404s a saved-rule preview pointing at another user rule', async () => {
    const second = await helpers.signUpSecondUser();
    const foreign = await helpers.asUser({
      cookies: second.cookies,
      fn: () => helpers.createAutomation({ payload: helpers.buildAutomationPayload(), raw: true }),
    });

    expect((await helpers.previewAutomation({ payload: { automationId: foreign.id } })).statusCode).toBe(404);
  });

  it('caps the listed matches at `limit` while still counting every match', async () => {
    await syncBankRows({
      transactions: Array.from({ length: 3 }, (_, index) =>
        bankRow({ amount: -10 - index, date: daysAgo(index + 1), description: `Uber ride ${index + 1}` }),
      ),
    });

    const rule = await helpers.createAutomation({ payload: helpers.buildAutomationPayload(), raw: true });

    const result = await helpers.previewAutomation({ payload: { automationId: rule.id, limit: 1 }, raw: true });

    expect(result.matchedCount).toBe(3);
    expect(result.matches).toHaveLength(1);
  });

  it('422s a saved rule whose category was deleted', async () => {
    const category = await helpers.addCustomCategory({ name: 'Doomed', color: '#333333', raw: true });
    const rule = await helpers.createAutomation({
      payload: helpers.buildAutomationPayload({
        actions: [{ type: 'set_category', categoryId: category.id as RecordId }],
      }),
      raw: true,
    });
    await helpers.deleteCustomCategory({ categoryId: category.id });

    expect((await helpers.previewAutomation({ payload: { automationId: rule.id } })).statusCode).toBe(422);
  });

  it('rejects a body carrying neither or both of conditions and automationId', async () => {
    const conditions: AutomationConditions = {
      match: 'all',
      items: [{ field: 'note', operator: 'contains_any', value: ['uber'] }],
    };

    expect((await helpers.previewAutomation({ payload: {} })).statusCode).toBe(422);
    expect(
      (await helpers.previewAutomation({ payload: { conditions, automationId: generateRandomRecordId() } })).statusCode,
    ).toBe(422);
  });
});
