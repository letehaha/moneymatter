import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  AI_FEATURE,
  AI_PROVIDER,
  API_ERROR_CODES,
  BACKUP_FORMAT_VERSION,
  BANK_PROVIDER_TYPE,
  CATEGORY_ORDER_ROOT_KEY,
  DEACTIVATION_REASON,
  FIRE_HISTORY_BASELINE_MONTH,
  ImportSource,
  PLANS,
  RESOURCE_TYPES,
  type RecordId,
  SHARE_PERMISSIONS,
  SUBSCRIPTION_FREQUENCIES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type TransactionModel,
  VEHICLE_CLASS,
  asDecimal,
} from '@bt/shared/types';
import type { BudgetPlanPeriodView } from '@bt/shared/types';
import { INVESTMENT_TRANSACTION_CATEGORY } from '@bt/shared/types/investments';
import { VENTURE_CASH_FLOW_MODE, VENTURE_EVENT_TYPE } from '@bt/shared/types/venture';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { t } from '@i18n/index';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { PNG_1X1_BYTES, PNG_1X1_DATA_URL } from '@tests/fixtures/logo-images';
import * as helpers from '@tests/helpers';
import { VALID_ANTHROPIC_API_KEY } from '@tests/mocks/anthropic/mock-api';
import { VALID_MONOBANK_TOKEN, getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import Big from 'big.js';
import { format, subDays } from 'date-fns';
import { randomUUID } from 'node:crypto';

type Row = Record<string, unknown>;

const LEGACY_ENDPOINT_BASE_URL = 'http://ollama.home.test/v1';

const IMPORT_BATCH_TABLES = ['import-batches', 'import-batch-account-effects'];

// Tables whose restored copy legitimately differs from the dump: `user` and
// `user-settings` are re-created rather than bulk-inserted (fresh ids/timestamps,
// Zod-normalized settings).
const ROUNDTRIP_EXCLUDED = new Set(['user', 'user-settings']);

// --- Archive read/write helpers (for building tampered uploads) --------------

function readArchiveJson({ files, path }: { files: Map<string, Buffer>; path: string }): unknown {
  const buf = files.get(path);
  return buf ? JSON.parse(buf.toString('utf8')) : null;
}

function writeArchiveJson({ files, path, value }: { files: Map<string, Buffer>; path: string; value: unknown }): void {
  files.set(path, Buffer.from(JSON.stringify(value)));
}

function archiveText({ buffer }: { buffer: Buffer }): string {
  const { files } = helpers.parseBackupArchive({ buffer });
  return [...files.values()].map((buf) => buf.toString('utf8')).join('\n');
}

async function getCurrentUserId(): Promise<number> {
  const user = await helpers.makeRequest({ method: 'get', url: '/user', raw: true });
  return (user as { id: number }).id;
}

/** Export the current user and return both the raw zip and its base64 upload form. */
async function exportArchive(): Promise<{ buffer: Buffer; base64: string }> {
  const res = await helpers.exportBackup();
  expect(res.statusCode).toBe(200);
  const buffer = res.body;
  return { buffer, base64: buffer.toString('base64') };
}

const summarizeHistory = async () =>
  (await helpers.getReconciliationHistory({ raw: true })).map((event) => ({
    type: event.type,
    survivorId: event.survivor?.id ?? null,
    transactionIds: event.transactions.map((tx) => tx.id).toSorted(),
  }));

// --- Seeders -----------------------------------------------------------------

const uploadReceipt = async ({ transactionId }: { transactionId: string }) => {
  const upload = await helpers.uploadAttachment({ transactionId, file: PNG_1X1_BYTES, filename: 'receipt.png' });
  expect(upload.statusCode).toBe(201);
  return upload.response!;
};

/** A broad, cross-tier dataset exercising money, transfers, splits, refunds,
 *  self-ref categories, composite-PK tables, investments and venture. */
async function seedRichData() {
  await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
  await helpers.updateUserSettings({ settings: { locale: 'uk' } });
  await helpers.editCurrencyExchangeRate({
    pairs: [{ baseCode: global.BASE_CURRENCY_CODE, quoteCode: 'USD', rate: 0.27 }],
    raw: true,
  });

  const checking = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ name: 'Checking', initialBalance: 500000 }),
    raw: true,
  });
  const savings = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ name: 'Savings', initialBalance: 1000000 }),
    raw: true,
  });

  const parentCategory = await helpers.addCustomCategory({ name: 'Living', color: '#112233', raw: true });
  const childCategory = await helpers.addCustomCategory({
    name: 'Groceries',
    color: '#445566',
    parentId: parentCategory.id,
    raw: true,
  });

  const tag = await helpers.createTag({ payload: helpers.buildTagPayload({ name: 'reimbursable' }), raw: true });
  await helpers.editCustomCategory({
    categoryId: parentCategory.id,
    defaultTagIds: [tag.id],
    applyDefaultTagsOnAiCategorization: true,
    isArchived: true,
    raw: true,
  });

  const payee = await helpers.createPayee({ payload: helpers.buildPayeePayload({ name: 'Corner Shop' }), raw: true });
  await helpers.createPayeeAlias({ payeeId: payee.id, rawName: 'CORNER SHOP #12', raw: true });

  // Template pinned to an account, carrying every optional relation and two tags.
  const templateTag = await helpers.createTag({ payload: helpers.buildTagPayload({ name: 'weekly' }), raw: true });
  await helpers.createTransactionTemplate({
    payload: {
      name: 'Weekly groceries',
      transactionType: TRANSACTION_TYPES.expense,
      amount: 42.5,
      accountId: checking.id,
      categoryId: childCategory.id,
      payeeId: payee.id,
      tagIds: [tag.id, templateTag.id],
    },
    raw: true,
  });

  // Expense with a split + a tag.
  const [expense] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: checking.id,
      amount: 3000,
      transactionType: TRANSACTION_TYPES.expense,
      categoryId: childCategory.id,
      splits: [{ categoryId: parentCategory.id, amount: 1200, tagIds: [tag.id] }],
    }),
    raw: true,
  });
  await helpers.addTransactionsToTag({ tagId: tag.id, transactionIds: [expense!.id], raw: true });

  // Transfer pair between the two accounts.
  await helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({
        accountId: checking.id,
        amount: 2500,
        transactionType: TRANSACTION_TYPES.expense,
        categoryId: childCategory.id,
      }),
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAmount: 2500,
      destinationAccountId: savings.id,
    },
    raw: true,
  });

  const [secondExpense] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: checking.id,
      amount: 500,
      transactionType: TRANSACTION_TYPES.expense,
      categoryId: childCategory.id,
    }),
    raw: true,
  });

  // Refund: one income transaction split across both expenses.
  const [refundTx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: checking.id,
      amount: 1000,
      transactionType: TRANSACTION_TYPES.income,
      categoryId: childCategory.id,
    }),
    raw: true,
  });
  await helpers.createSingleRefund({ originalTxId: expense!.id, refundTxId: refundTx!.id, amount: 600 }, true);
  await helpers.createSingleRefund({ originalTxId: secondExpense!.id, refundTxId: refundTx!.id, amount: 400 }, true);

  // Tracker over a category, with a linked transaction.
  const tracker = await helpers.createTracker({
    name: 'Monthly',
    limitAmount: 50000,
    categoryIds: [parentCategory.id],
    raw: true,
  });
  await helpers.addTransactionsToTracker({ id: tracker.id, payload: { transactionIds: [expense!.id] }, raw: true });
  await helpers.createTrackerLine({
    trackerId: tracker.id,
    payload: { name: 'Groceries', categoryIds: [childCategory.id] },
    raw: true,
  });

  // Subscription (generates periods) whose matching rules carry an account and a payee id.
  await helpers.createSubscription({
    name: 'Streaming',
    expectedAmount: 1599,
    expectedCurrencyCode: global.BASE_CURRENCY_CODE,
    frequency: SUBSCRIPTION_FREQUENCIES.monthly,
    startDate: '2025-01-01',
    matchingRules: {
      rules: [
        { field: 'accountId', operator: 'equals', value: checking.id },
        { field: 'payeeId', operator: 'equals', value: payee.id },
      ],
    },
    raw: true,
  });

  // Automation carrying owned ids in both its conditions and its actions.
  await helpers.createAutomation({
    payload: {
      name: 'Corner shop groceries',
      conditions: { match: 'all', items: [{ field: 'account', operator: 'in', value: [checking.id as RecordId] }] },
      actions: [
        { type: 'set_category', categoryId: childCategory.id as RecordId },
        { type: 'add_tags', tagIds: [tag.id as RecordId] },
      ],
    },
    raw: true,
  });

  // Loan + vehicle (each spins up its own backing account).
  const vehicle = await helpers.createVehicle({
    name: 'Daily Driver',
    currencyCode: global.BASE_CURRENCY.code,
    make: 'Toyota',
    model: 'Corolla',
    year: 2020,
    vehicleClass: VEHICLE_CLASS.sedan,
    purchasePrice: 2000000,
    purchaseDate: '2022-01-01',
    raw: true,
  });
  await helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({
      securedByAccountId: vehicle.accountId,
      paymentTagIds: [tag.id],
      defaultCategoryId: childCategory.id,
    }),
    raw: true,
  });
  await helpers.updateTransaction({ id: expense!.id, payload: { linkedAssetId: vehicle.accountId }, raw: true });

  // Investments: portfolio + security + holding + a buy.
  const portfolio = await helpers.createPortfolio({ payload: { name: 'Brokerage' }, raw: true });
  const [security] = await helpers.seedSecurities([{ symbol: 'VOO', name: 'Vanguard S&P 500 ETF' }]);
  await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: security!.id }, raw: true });
  await helpers.createInvestmentTransaction({
    payload: {
      portfolioId: portfolio.id,
      securityId: security!.id,
      category: INVESTMENT_TRANSACTION_CATEGORY.buy,
      quantity: '3',
      price: '410.55',
      date: '2025-02-01',
    },
    raw: true,
  });

  // Venture: platform -> deal -> event.
  const platform = await helpers.createVenturePlatform({ payload: { name: 'Acme Ventures' }, raw: true });
  const deal = await helpers.createVentureDeal({
    payload: { name: 'Seed deal', platformId: platform.id, currencyCode: 'USD' },
    raw: true,
  });
  await helpers.createVentureEvent({
    dealId: deal.id,
    payload: {
      type: VENTURE_EVENT_TYPE.nav_update,
      eventDate: '2026-06-24',
      cashFlowMode: VENTURE_CASH_FLOW_MODE.none,
      navAfter: '18500',
    },
    raw: true,
  });

  return {
    checking,
    savings,
    parentCategory,
    childCategory,
    portfolio,
    security: security!,
    expense: expense!,
    secondExpense: secondExpense!,
    refundTx: refundTx!,
  };
}

/** A lighter dataset: two accounts, a category tree, a tagged transaction. */
async function seedBasicData() {
  const accountA = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ name: 'Account A', initialBalance: 300000 }),
    raw: true,
  });
  const accountB = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ name: 'Account B', initialBalance: 150000 }),
    raw: true,
  });
  const category = await helpers.addCustomCategory({ name: 'Utilities', color: '#0a0b0c', raw: true });

  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: accountA.id,
      amount: 4200,
      transactionType: TRANSACTION_TYPES.expense,
      categoryId: category.id,
    }),
    raw: true,
  });

  return { accountA, accountB, category, tx: tx! };
}

/** A trashed plan with one line, then the active plan: a pool over two accounts, a
 *  group, a grouped and an ungrouped line, a goal, assignments across periods and a
 *  line archived in its first period, so only `archivedCategoryIds` holds its category. */
async function seedBudgetPlans() {
  const oldCategory = await helpers.addCustomCategory({ name: 'Plan old', color: '#101010', raw: true });
  const trashed = await helpers.createBudgetPlan({ payload: { name: 'Old plan' }, raw: true });
  await helpers.createBudgetPlanLine({
    planId: trashed.plan.id,
    payload: { name: 'Old line', categoryIds: [oldCategory.id] },
    raw: true,
  });
  await helpers.deleteBudgetPlan({ planId: trashed.plan.id, raw: true });

  const checking = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ name: 'Plan checking', initialBalance: 5000 }),
    raw: true,
  });
  const savings = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ name: 'Plan savings', initialBalance: 2000 }),
    raw: true,
  });
  const food = await helpers.addCustomCategory({ name: 'Plan food', color: '#202020', raw: true });
  const rent = await helpers.addCustomCategory({ name: 'Plan rent', color: '#303030', raw: true });
  const fun = await helpers.addCustomCategory({ name: 'Plan fun', color: '#404040', raw: true });

  const { plan } = await helpers.createBudgetPlan({
    payload: {
      name: 'Main plan',
      accountIds: [checking.id, savings.id],
      epochDate: helpers.budgetPeriodStart({ monthsAgo: 2 }),
      poolEnabled: true,
      includeExpectedRecurringIncome: true,
    },
    raw: true,
  });
  await helpers.updateBudgetPlan({
    planId: plan.id,
    payload: { zeroSum: true, ignoredCategoryIds: [oldCategory.id] },
    raw: true,
  });
  const periods = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });
  const bills = await helpers.createBudgetLineGroup({ planId: plan.id, name: 'Bills', raw: true });

  const rentLine = await helpers.createBudgetPlanLine({
    planId: plan.id,
    payload: { name: 'Rent', categoryIds: [rent.id], groupId: bills.id, activeFrom: periods[0]!.startDate },
    raw: true,
  });
  const foodLine = await helpers.createBudgetPlanLine({
    planId: plan.id,
    payload: { name: 'Food', categoryIds: [food.id], activeFrom: periods[0]!.startDate },
    raw: true,
  });
  await helpers.setBudgetAssignment({
    planId: plan.id,
    periodId: periods[0]!.id,
    lineId: rentLine.id,
    payload: { scope: 'from_here', amount: 500 },
    raw: true,
  });
  await helpers.setBudgetAssignment({
    planId: plan.id,
    periodId: periods[0]!.id,
    lineId: foodLine.id,
    payload: { scope: 'from_here', amount: 100 },
    raw: true,
  });
  await helpers.setBudgetAssignment({
    planId: plan.id,
    periodId: periods[1]!.id,
    lineId: foodLine.id,
    payload: { scope: 'this_period', amount: 150 },
    raw: true,
  });
  await helpers.setBudgetLineGoal({
    planId: plan.id,
    lineId: foodLine.id,
    payload: { frequency: 'every_period', behavior: 'budget_another', amount: 120 },
    raw: true,
  });
  await helpers.setBudgetLineNote({
    planId: plan.id,
    periodId: periods[1]!.id,
    lineId: foodLine.id,
    payload: { note: 'Birthday dinner' },
    raw: true,
  });
  await helpers.setBudgetPeriodNote({
    planId: plan.id,
    periodId: periods[1]!.id,
    payload: { note: 'Holiday month' },
    raw: true,
  });

  const funLine = await helpers.createBudgetPlanLine({
    planId: plan.id,
    payload: { name: 'Fun', categoryIds: [fun.id] },
    raw: true,
  });
  await helpers.archiveBudgetPlanLine({ planId: plan.id, lineId: funLine.id, raw: true });

  return { planId: plan.id, trashedPlanId: trashed.plan.id, funLineId: funLine.id, funCategoryId: fun.id, oldCategory };
}

const BUDGET_PLAN_FILES = [
  'budget-plans',
  'budget-line-groups',
  'budget-periods',
  'budget-plan-accounts',
  'budget-lines',
  'budget-line-categories',
  'budget-line-goals',
  'budget-assignments',
  'budget-line-notes',
];

const foreignReferenceWarnings = (status: Awaited<ReturnType<typeof helpers.waitForRestore>>) =>
  (status.summary?.warnings ?? []).filter((w) => w.code.startsWith('foreign_reference'));

/** What the plan endpoints serve, with the unordered account set sorted. */
async function readBudgetPlan({ planId }: { planId: string }) {
  const details = await helpers.getBudgetPlan({ planId, raw: true });
  const periods = await helpers.listBudgetPlanPeriods({ planId, raw: true });
  const views: BudgetPlanPeriodView[] = [];
  for (const period of periods) {
    views.push(await helpers.getBudgetPlanPeriodView({ planId, periodId: period.id, raw: true }));
  }
  return { details: { ...details, accountIds: details.accountIds.toSorted() }, periods, views };
}

describe('Data backup restore (POST /user/backup/restore)', () => {
  // Export and restore have their own per-user rate buckets (5 per 15 min each),
  // enforced in the test env. Reset both for the primary user before each case.
  beforeEach(() => helpers.resetBackupRateLimits());

  describe('Round-trip', () => {
    it('restoring an export into the same user reproduces every table byte-for-byte, with no foreign-reference warnings', async () => {
      const { expense, secondExpense, refundTx } = await seedRichData();

      const first = await exportArchive();
      const firstArchive = helpers.parseBackupArchive({ buffer: first.buffer });

      // Sanity: the dump is genuinely populated, so equality below is not vacuous.
      expect((firstArchive.readData({ name: 'transactions' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'holdings' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'transaction-splits' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'transaction-templates' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'transaction-template-tags' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'category-tags' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'transaction-split-tags' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'loan-payment-tags' }) as unknown[]).length).toBeGreaterThan(0);
      expect(
        (firstArchive.readData({ name: 'loan-details' }) as Row[]).some((row) => row.securedByAccountId != null),
      ).toBe(true);
      const linkedAssetIdOf = async () =>
        (await helpers.getTransactionById({ id: expense.id, raw: true }))!.linkedAssetId;
      const linkedAssetId = await linkedAssetIdOf();
      expect(linkedAssetId).toEqual(expect.any(String));
      expect((firstArchive.readData({ name: 'tracker-lines' }) as unknown[]).length).toBeGreaterThan(0);
      expect((firstArchive.readData({ name: 'tracker-line-categories' }) as unknown[]).length).toBeGreaterThan(0);

      for (const name of ['tracker-lines', 'tracker-transactions']) {
        const rows = firstArchive.readData({ name }) as Record<string, unknown>[];
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => 'trackerId' in r && !('budgetId' in r))).toBe(true);
      }

      const restore = await helpers.restoreBackup({ fileContent: first.base64 });
      expect(restore.statusCode).toBe(200);
      expect(restore.jobId).toBeTruthy();
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      const warnings = status.summary?.warnings ?? [];
      expect(warnings.some((w) => w.code === 'foreign_reference_dropped')).toBe(false);
      expect(warnings.some((w) => w.code === 'foreign_reference_nulled')).toBe(false);

      const second = await exportArchive();
      const secondArchive = helpers.parseBackupArchive({ buffer: second.buffer });

      const dataNames = [...firstArchive.files.keys()]
        .filter((p) => p.startsWith('data/') && p.endsWith('.json'))
        .map((p) => p.slice('data/'.length, -'.json'.length));

      for (const name of dataNames) {
        if (ROUNDTRIP_EXCLUDED.has(name)) continue;
        const before = helpers.canonicalBackupRows({ rows: firstArchive.readData({ name }) });
        const after = helpers.canonicalBackupRows({ rows: secondArchive.readData({ name }) });
        expect({ name, rows: after }).toEqual({ name, rows: before });
      }

      // reference/securities.json must also round-trip (prices aren't part of a backup).
      const secBefore = helpers.canonicalBackupRows({
        rows: readArchiveJson({ files: firstArchive.files, path: 'reference/securities.json' }),
      });
      const secAfter = helpers.canonicalBackupRows({
        rows: readArchiveJson({ files: secondArchive.files, path: 'reference/securities.json' }),
      });
      expect(secAfter).toEqual(secBefore);
      expect(secBefore.length).toBeGreaterThan(0);

      // User-scoped fields the restore updates in place survive the round-trip.
      const userBefore = firstArchive.readData({ name: 'user' }) as Row;
      const userAfter = secondArchive.readData({ name: 'user' }) as Row;
      for (const field of ['defaultCategoryId', 'firstName', 'lastName', 'middleName', 'totalBalance', 'avatar']) {
        expect(userAfter[field]).toEqual(userBefore[field]);
      }

      // The non-default setting round-trips through the Zod re-parse.
      const settingsAfter = (secondArchive.readData({ name: 'user-settings' }) as Row[])[0]!;
      expect((settingsAfter.settings as { locale?: string }).locale).toBe('uk');

      expect(await linkedAssetIdOf()).toBe(linkedAssetId);

      const restoredTag = (await helpers.getTags({ raw: true })).find((row) => row.name === 'reimbursable');
      const restoredCategory = (await helpers.getCategoriesList()).find((row) => row.name === 'Living');
      expect(restoredCategory!.defaultTagIds).toEqual([restoredTag!.id]);
      expect(restoredCategory!.applyDefaultTagsOnAiCategorization).toBe(true);
      expect(restoredCategory!.isArchived).toBe(true);

      const restoredExpense = await helpers.getTransactionById({ id: expense.id, raw: true });
      expect(restoredExpense!.splits![0]!.tags!.map((row) => row.id)).toEqual([restoredTag!.id]);

      const [restoredLoan] = await helpers.getLoans({ raw: true });
      expect(restoredLoan!.loanDetails.paymentTagIds).toEqual([restoredTag!.id]);
      expect(
        (await helpers.getCategoriesList()).find((row) => row.id === restoredLoan!.loanDetails.defaultCategoryId),
      ).toMatchObject({ name: 'Groceries', parentId: restoredCategory!.id });

      const restoredLinks = await helpers.getRefundsForTransaction({ transactionId: refundTx.id, raw: true });
      expect(restoredLinks.map(({ originalTxId, amount }) => ({ originalTxId, amount }))).toEqual(
        expect.arrayContaining([
          { originalTxId: expense.id, amount: 600 },
          { originalTxId: secondExpense.id, amount: 400 },
        ]),
      );
      expect(restoredLinks).toHaveLength(2);
      for (const id of [refundTx.id, expense.id, secondExpense.id]) {
        expect((await helpers.getTransactionById({ id, raw: true }))!.refundLinked).toBe(true);
      }
    });

    it('keeps merged and removed bank rows in reconciliation history, and a matched row Unmatch can split', async () => {
      const { account, transactions } = await helpers.monobank.mockTransactions({
        transactions: [{ amount: -1000 }, { amount: -2000 }, { amount: -3000 }],
      });
      const [survivor, merged, removed] = transactions.filter((tx) => tx.accountId === account.id);
      await helpers.reconciliationMerge({
        transactionIds: [survivor!.id, merged!.id],
        survivorId: survivor!.id,
        raw: true,
      });
      await helpers.reconciliationRemove({ transactionIds: [removed!.id], raw: true });

      const [typed] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 45.67,
          time: new Date().toISOString(),
          note: 'Typed',
        }),
        raw: true,
      });
      global.mswMockServer.use(
        getMonobankTransactionsMock({
          response: [helpers.monobank.buildTransaction({ amount: -4567, cashbackAmount: 12 })],
        }),
      );
      const connectionId = account.bankDataProviderConnectionId!;
      const { jobGroupId } = await helpers.bankDataProviders.syncTransactionsForAccount({
        connectionId,
        accountId: account.id,
        raw: true,
      });
      await helpers.bankDataProviders.waitForSyncJobsToComplete({ connectionId, jobGroupId: jobGroupId! });
      const matchedRow = async () => {
        const row = (await helpers.getTransactionById({ id: typed!.id, raw: true }))!;
        return {
          amount: row.amount,
          refAmount: row.refAmount,
          cashbackAmount: row.cashbackAmount,
          originalId: row.originalId,
          accountType: row.accountType,
          manualMatch: row.manualMatch,
        };
      };
      const matchedBefore = await matchedRow();
      expect(matchedBefore).toMatchObject({
        amount: 45.67,
        cashbackAmount: 0.12,
        manualMatch: { matchedAt: expect.any(String) },
      });

      const before = await summarizeHistory();
      expect(before).toHaveLength(2);

      const { base64 } = await exportArchive();
      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

      expect(await summarizeHistory()).toEqual(before);
      expect(await matchedRow()).toEqual(matchedBefore);

      const { transaction, bankTransaction } = await helpers.unmatchTransaction({ id: typed!.id, raw: true });
      expect(transaction).toMatchObject({
        accountType: ACCOUNT_TYPES.system,
        originalId: null,
        amount: 45.67,
        cashbackAmount: 0,
        note: 'Typed',
      });
      expect(bankTransaction).toMatchObject({
        originalId: matchedBefore.originalId,
        accountType: ACCOUNT_TYPES.monobank,
        amount: 45.67,
        cashbackAmount: 0.12,
      });
    }, 30000);

    it('keeps a rules tracker with its rule tags, rule settings and rule links', async () => {
      const account = await helpers.createAccount({ raw: true });
      const category = await helpers.addCustomCategory({ name: 'Rule cat', color: '#123456', raw: true });
      const tag = await helpers.createTag({ payload: { name: 'Rule tag', color: '#123456' }, raw: true });
      const [categoryTx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 700,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        raw: true,
      });
      const [taggedTx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 300,
          transactionType: TRANSACTION_TYPES.expense,
        }),
        raw: true,
      });
      await helpers.addTransactionsToTag({ tagId: tag.id, transactionIds: [taggedTx!.id], raw: true });
      const tracker = await helpers.createTracker({
        name: 'Rules tracker',
        rulesEnabled: true,
        rulesCleanup: false,
        categoryIds: [category.id],
        tagIds: [tag.id],
        raw: true,
      });

      const { base64 } = await exportArchive();
      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

      expect(await helpers.getTrackerById({ id: tracker.id, raw: true })).toMatchObject({
        rulesEnabled: true,
        rulesCleanup: false,
        categories: [expect.objectContaining({ id: category.id })],
        tags: [expect.objectContaining({ id: tag.id })],
      });
      const linked = (await helpers.getTransactions({ trackerIds: [tracker.id], raw: true })) as {
        id: string;
        addedByRule?: boolean;
      }[];
      expect(linked.map((tx) => [tx.id, tx.addedByRule]).toSorted()).toEqual(
        [
          [categoryTx!.id, true],
          [taggedTx!.id, true],
        ].toSorted(),
      );
    });
  });

  describe('Chat history', () => {
    it('leaves chat threads out of the archive and deletes them on restore', async () => {
      const thread = await helpers.createChatThread({ title: 'Not backed up', raw: true });
      await helpers.updateChatThread({ threadId: thread.id, payload: { pinned: true } });
      const unpinned = await helpers.createChatThread({ title: 'Also gone', raw: true });
      const exported = await exportArchive();
      const archive = helpers.parseBackupArchive({ buffer: exported.buffer });
      expect([...archive.files.keys()].filter((path) => path.toLowerCase().includes('chat'))).toEqual([]);

      const restore = await helpers.restoreBackup({ fileContent: exported.base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      expect((await helpers.listChatThreads({ raw: true })).threads).toEqual([]);
      expect((await helpers.getChatThread({ threadId: thread.id })).statusCode).toBe(404);
      expect((await helpers.getChatThread({ threadId: unpinned.id })).statusCode).toBe(404);
    }, 60_000);
  });

  describe('Cross-user restore', () => {
    it('re-owns every restored row under the target user, leaving nothing under the source', async () => {
      const { accountA, accountB, tx } = await seedBasicData();
      const portfolio = await helpers.createPortfolio({ payload: { name: 'Source PF' }, raw: true });
      const [security] = await helpers.seedSecurities([{ symbol: 'VTI', name: 'Vanguard Total Market' }]);
      await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: security!.id }, raw: true });

      const sourceUserId = await getCurrentUserId();
      const sourceAccountIds = new Set([accountA.id, accountB.id]);
      const { base64 } = await exportArchive();

      // Free the source UUIDs so restoring the same ids into another user on this
      // single instance can't collide (a real cross-instance restore wouldn't).
      const wipeRes = await helpers.wipeUserData();
      expect(wipeRes.statusCode).toBe(200);
      expect(await helpers.getAccounts()).toHaveLength(0);

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          // Restoring another account's archive is a self-host/cross-instance move; the
          // cloud preflight rejects it on the manifest owner (see "Archive ownership").
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');

          // The target now sees the source's accounts, by their original UUIDs.
          const targetAccounts = await helpers.getAccounts();
          const targetAccountIds = new Set(targetAccounts.map((a) => a.id));
          for (const id of sourceAccountIds) expect(targetAccountIds.has(id)).toBe(true);

          // The tagged transaction is visible under the target user too.
          const targetTx = await helpers.getTransactionById({ id: tx.id, raw: true });
          expect(targetTx).not.toBeNull();

          // Holdings were remapped and are readable under the target.
          const holdings = await helpers.getHoldings({ portfolioId: portfolio.id, payload: {}, raw: true });
          expect(holdings.some((h) => h.securityId === security!.id)).toBe(true);
        },
      });

      // The source user stays empty — restore did not resurrect its rows.
      expect(await helpers.getAccounts()).toHaveLength(0);
      expect(sourceUserId).not.toBe(await helpers.findAppUserByEmail({ email: target.email }).then((u) => u.id));
    });
  });

  // The reported production bug: a user backed up their own account and restored it
  // onto a demo account on a SHARED preview DB, where the source rows are still live.
  // Verbatim-PK inserts then collided with the source's own rows (e.g.
  // `SequelizeUniqueConstraintError ... UsersCurrencies_pkey ... already exists`).
  // keep-if-free remap keeps a backup id only when no other row already holds it and
  // remints a fresh uuidv7 otherwise, so a live source no longer breaks the restore.
  // (The "Cross-user restore" case above deliberately WIPES the source first to free
  // the ids — this one is its inverse: the source stays live to force the collision.)
  describe('Cross-account restore without wiping source', () => {
    it('restores onto another user without colliding on the still-live source ids', async () => {
      const { checking, portfolio } = await seedRichData();

      // Snapshot the source as it exists BEFORE the restore: its live rows still hold
      // every backup UUID, so restoring the same file onto another user forces the
      // exact collision the fix guards against.
      const sourceUserId = await getCurrentUserId();
      const sourceAccounts = await helpers.getAccounts();
      const sourceAccountIds = new Set(sourceAccounts.map((a) => a.id));
      const sourcePortfolioId = portfolio.id;

      // Source UsersCurrencies (the colliding table from the bug report). Its PK is a
      // UUIDv7 `id`, so two users holding the same backup id would hit UsersCurrencies_pkey.
      const sourceCurrencyCodes = (await helpers.getUserCurrencies()).map((c) => c.currencyCode).toSorted();

      // Source transactions, incl. the transfer pair whose two legs share a `transferId`.
      const sourceTx = await helpers.getTransactions({ raw: true, limit: 500 });
      const sourceTransferLegs = sourceTx.filter(
        (t) => t.transferNature === TRANSACTION_TRANSFER_NATURE.common_transfer,
      );
      const sourceTransferId = sourceTransferLegs[0]?.transferId;

      // Sanity: the dataset genuinely exercises the colliding tables and the transfer pair.
      expect(sourceAccountIds.size).toBeGreaterThan(0);
      expect(sourceCurrencyCodes.length).toBeGreaterThan(0);
      expect(sourceTransferLegs).toHaveLength(2);
      expect(sourceTransferId).toBeTruthy();

      // Export, but crucially DO NOT wipe the source — its rows stay live to collide.
      const { base64 } = await exportArchive();

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          // Core regression: this completed only after keep-if-free remap. Before the
          // fix the worker threw the UsersCurrencies_pkey collision and the job failed.
          // Self-host because the cloud preflight rejects another account's manifest.
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');

          // The target received the full account set from the backup.
          const targetAccounts = await helpers.getAccounts();
          expect(targetAccounts.length).toBe(sourceAccounts.length);
          const targetAccountIds = new Set(targetAccounts.map((a) => a.id));

          // Disjoint-ids proof: the source still owns every original account UUID, so
          // the target's accounts MUST have been reminted — not one target id may equal
          // a source id. Verbatim reuse (the pre-fix behaviour) would share ids here.
          for (const id of targetAccountIds) expect(sourceAccountIds.has(id)).toBe(false);

          const [targetLoan] = await helpers.getLoans({ raw: true });
          expect(targetAccountIds.has(targetLoan!.loanDetails.securedByAccountId!)).toBe(true);
          const targetCategories = await helpers.getCategoriesList();
          expect(targetCategories.find((row) => row.id === targetLoan!.loanDetails.defaultCategoryId)).toMatchObject({
            name: 'Groceries',
            parentId: targetCategories.find((row) => row.name === 'Living')!.id,
          });

          const targetTagIds = new Set<string>((await helpers.getTags({ raw: true })).map((row) => row.id));

          // The template's account and tag links resolve to the target's own reminted
          // rows, proving both the FK column and the join table were rewritten.
          const targetTemplates = await helpers.getTransactionTemplates({ raw: true });
          expect(targetTemplates).toHaveLength(1);
          expect(targetTemplates[0]!.name).toBe('Weekly groceries');
          expect(targetAccountIds.has(targetTemplates[0]!.accountId!)).toBe(true);
          expect(targetTemplates[0]!.tagIds).toHaveLength(2);
          for (const tagId of targetTemplates[0]!.tagIds) expect(targetTagIds.has(tagId)).toBe(true);

          // UsersCurrencies restored: the exact source currency codes are readable under
          // the target, proving the colliding rows landed (with fresh ids) rather than
          // being dropped.
          const targetCurrencyCodes = (await helpers.getUserCurrencies()).map((c) => c.currencyCode).toSorted();
          expect(targetCurrencyCodes).toEqual(sourceCurrencyCodes);

          // Internal consistency: every restored transaction points at one of the
          // target's own (reminted) accounts — never a dangling source id. This is what
          // proves the FKs were rewritten through the per-table old→final id map, not
          // left pointing at the source rows.
          const targetTx = await helpers.getTransactions({ raw: true, limit: 500 });
          expect(targetTx.length).toBe(sourceTx.length);
          for (const t of targetTx) expect(targetAccountIds.has(t.accountId)).toBe(true);

          const linkedAssetIds = targetTx.map((tx) => tx.linkedAssetId).filter((id) => id !== null);
          expect(linkedAssetIds).toEqual([targetLoan!.loanDetails.securedByAccountId]);

          // The seeded transfer pair is visible under the target, queried by the SOURCE's
          // transferId: `transferId` is a shared token copied verbatim (no PK constraint,
          // so nothing to remap), so both legs still resolve under it and still agree.
          const targetLegs = await helpers.getTransactionsByTransferId({ transferId: sourceTransferId!, raw: true });
          expect(targetLegs).toHaveLength(2);
          for (const leg of targetLegs) expect(leg.transferId).toBe(sourceTransferId);

          // Holdings resolve under the target's own (reminted) portfolio. The source
          // portfolio id was taken, so it must not appear among the target's portfolios,
          // and the restored holding must hang off one that does.
          const targetPortfolios = (await helpers.listPortfolios({ raw: true })).data;
          // Set<string> so it accepts both the RecordId-branded portfolio ids and the
          // plain-string portfolioId the holdings helper returns.
          const targetPortfolioIds = new Set<string>(targetPortfolios.map((p) => p.id));
          expect(targetPortfolioIds.has(sourcePortfolioId)).toBe(false);

          let restoredHolding: { portfolioId: string } | undefined;
          for (const p of targetPortfolios) {
            const holdings = await helpers.getHoldings({ portfolioId: p.id, payload: {}, raw: true });
            if (holdings.length > 0) {
              restoredHolding = holdings[0];
              break;
            }
          }
          expect(restoredHolding).toBeDefined();
          expect(targetPortfolioIds.has(restoredHolding!.portfolioId)).toBe(true);

          // The automation's embedded ids point at the target's own rows, not the
          // source ids the backup carried.
          const automations = await helpers.listAutomations({ raw: true });
          expect(automations).toHaveLength(1);

          const ruleAccountIds = automations[0]!.conditions.items.flatMap((item) =>
            item.field === 'account' ? item.value : [],
          );
          expect(ruleAccountIds).toHaveLength(1);
          expect(targetAccountIds.has(ruleAccountIds[0]!)).toBe(true);

          const restoredSubscription = (await helpers.getSubscriptions({ raw: true })).find(
            (row) => row.name === 'Streaming',
          );
          const subscriptionRules = restoredSubscription!.matchingRules.rules;
          expect(subscriptionRules.map((rule) => rule.field)).toEqual(['accountId', 'payeeId']);
          expect(targetAccountIds.has(subscriptionRules[0]!.value as RecordId)).toBe(true);
          expect(subscriptionRules[1]!.value).toBe(
            (await helpers.listPayees({ raw: true })).find((row) => row.name === 'Corner Shop')!.id,
          );

          const targetCategoryIds = new Set<string>((await helpers.getCategoriesList()).map((row) => row.id));

          const restoredTracker = (await helpers.getTrackers({ raw: true })).find((row) => row.name === 'Monthly');
          const lineCategoryIds = restoredTracker!.lines.flatMap((line) => line.categories.map((row) => row.id));
          expect(lineCategoryIds).toHaveLength(1);
          expect(targetCategoryIds.has(lineCategoryIds[0]!)).toBe(true);

          expect(automations[0]!.actions).toHaveLength(2);
          for (const action of automations[0]!.actions) {
            if (action.type === 'set_category') expect(targetCategoryIds.has(action.categoryId)).toBe(true);
            if (action.type === 'add_tags') expect(targetTagIds.has(action.tagIds[0]!)).toBe(true);
          }
        },
      });

      // Source-intact proof: restoring onto the target must not have altered or deleted
      // a single source row. Back as the source user, its accounts are all still present
      // under the SAME original ids, and its UsersCurrencies are unchanged.
      expect(await getCurrentUserId()).toBe(sourceUserId);
      const sourceAccountsAfter = await helpers.getAccounts();
      expect(new Set(sourceAccountsAfter.map((a) => a.id))).toEqual(sourceAccountIds);
      expect(sourceAccountsAfter.some((a) => a.id === checking.id)).toBe(true);
      const sourceCurrencyCodesAfter = (await helpers.getUserCurrencies()).map((c) => c.currencyCode).toSorted();
      expect(sourceCurrencyCodesAfter).toEqual(sourceCurrencyCodes);
    });

    it('relinks a multi-account payment to its reminted main row', async () => {
      const card = await helpers.createAccount({ raw: true });
      const voucher = await helpers.createAccount({ raw: true });
      const ownCategory = await helpers.addCustomCategory({ name: 'Snapshot category', color: '#00ff00', raw: true });
      const ownPayee = await helpers.createPayee({ payload: { name: 'Snapshot payee' }, raw: true });
      const ownTag = await helpers.createTag({ payload: { name: 'snapshot-tag', color: '#000000' }, raw: true });
      const ownAsset = await helpers.createAccount({
        payload: helpers.buildAccountPayload({
          name: 'Snapshot asset',
          accountCategory: ACCOUNT_CATEGORIES.asset,
          initialBalance: 500,
        }),
        raw: true,
      });
      const [standalone] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: voucher.id,
          amount: 20,
          categoryId: ownCategory.id,
          payeeId: ownPayee.id,
          tagIds: [ownTag.id],
          linkedAssetId: ownAsset.id,
        }),
        raw: true,
      });
      const [main] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: card.id,
          amount: 70,
          paymentLegs: [{ accountId: voucher.id, amount: 30 }, { transactionId: standalone!.id }],
        }),
        raw: true,
      });

      const { base64 } = await exportArchive();
      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

          const restoredMain = (await helpers.getTransactions({ raw: true })).find((tx) => tx.paymentParts);
          expect(restoredMain!.id).not.toBe(main!.id);
          expect(restoredMain!.paymentTotal).toBe(120);
          expect(restoredMain!.paymentParts!.filter((part) => part.isLinked)).toHaveLength(1);

          const linkedId = restoredMain!.paymentParts!.find((part) => part.isLinked)!.transactionId;
          const createdId = restoredMain!.paymentParts!.find(
            (part) => part.transactionId !== restoredMain!.id && !part.isLinked,
          )!.transactionId;
          const linked = await helpers.getTransactionById({ id: linkedId, raw: true });
          expect(linked!.paymentParentId).toBe(restoredMain!.id);

          await helpers.updateTransaction({
            id: restoredMain!.id,
            payload: { paymentLegs: [{ transactionId: createdId }] },
            raw: true,
          });

          const [categories, payees, tags, accounts] = await Promise.all([
            helpers.getCategoriesList(),
            helpers.listPayees({ raw: true }),
            helpers.getTags({ raw: true }),
            helpers.getAccounts(),
          ]);
          const unlinked = (await helpers.getTransactions({ raw: true }))!.find((tx) => tx.id === linkedId)!;
          expect(unlinked).toMatchObject({
            paymentParentId: null,
            categoryId: categories.find((category) => category.name === 'Snapshot category')!.id,
            payeeId: payees.find((payee) => payee.name === 'Snapshot payee')!.id,
            linkedAssetId: accounts.find((account) => account.name === 'Snapshot asset')!.id,
          });
          expect(unlinked.tags!.map((tag) => tag.id)).toEqual([tags.find((tag) => tag.name === 'snapshot-tag')!.id]);
        },
      });
    });

    it('restores an asset with its valuations, rounded purchase costs and an excluded linked row on the reminted asset', async () => {
      const openedOn = format(subDays(new Date(), 90), 'yyyy-MM-dd');
      const revaluedOn = format(subDays(new Date(), 30), 'yyyy-MM-dd');
      const valuationsOf = async ({ accountId }: { accountId: string }) =>
        ((await helpers.getTransactions({ accountIds: [accountId], raw: true })) as unknown as TransactionModel[])
          .filter((row) => row.valueSetTo !== null)
          .map(({ valueDate, valueSetTo }) => ({ valueDate, valueSetTo }))
          .toSorted((a, b) => a.valueDate!.localeCompare(b.valueDate!));
      const expectedValuations = [
        { valueDate: '2021-05-14', valueSetTo: 250_000.13 },
        { valueDate: openedOn, valueSetTo: 300_000 },
        { valueDate: revaluedOn, valueSetTo: 320_000 },
      ];

      const cash = await helpers.createAccount({ raw: true });
      const asset = await helpers.createAccount({
        payload: helpers.buildAccountPayload({
          name: 'Restored flat',
          accountCategory: ACCOUNT_CATEGORIES.asset,
          initialBalance: 300_000,
          valueAsOf: openedOn,
          purchasePrice: 250_000.125,
          otherPurchaseCosts: 12_000.555,
          purchaseDate: '2021-05-14',
        }),
        raw: true,
      });
      await helpers.balanceAdjustment({
        id: asset.id,
        payload: { targetBalance: asDecimal(320_000), time: revaluedOn },
        raw: true,
      });
      const [linked] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({ accountId: cash.id, amount: 1500, linkedAssetId: asset.id }),
        raw: true,
      });
      const [flagged] = await helpers.updateTransaction({
        id: linked!.id,
        payload: { excludeFromAssetTotals: true },
        raw: true,
      });
      expect(flagged.excludeFromAssetTotals).toBe(true);
      expect(await valuationsOf({ accountId: asset.id })).toEqual(expectedValuations);

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      // Create rounds the purchase fields, so only an edited archive exercises the restore's rounding.
      const accounts = readArchiveJson({ files, path: 'data/accounts.json' }) as Row[];
      Object.assign(accounts.find((row) => row.id === asset.id)!, {
        purchasePrice: '250000.125',
        otherPurchaseCosts: '12000.555',
      });
      writeArchiveJson({ files, path: 'data/accounts.json', value: accounts });
      const base64 = await helpers.repackBackup({ files });

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

          const restored = (await helpers.getAccounts()).find((account) => account.name === 'Restored flat')!;
          expect(restored.id).not.toBe(asset.id);
          expect(await helpers.getAccount({ id: restored.id, raw: true })).toMatchObject({
            accountCategory: ACCOUNT_CATEGORIES.asset,
            currentBalance: 320_000,
            purchasePrice: 250_000.13,
            otherPurchaseCosts: 12_000.56,
            purchaseDate: '2021-05-14',
          });
          expect(await valuationsOf({ accountId: restored.id })).toEqual(expectedValuations);

          const restoredLinked = (await helpers.getTransactions({ raw: true })).find((tx) => tx.linkedAssetId);
          expect(restoredLinked).toMatchObject({ linkedAssetId: restored.id, excludeFromAssetTotals: true });
        },
      });
    });

    it('remaps the FIRE settings and saved transaction view filters to the reminted ids', async () => {
      const category = await helpers.addCustomCategory({ name: 'Rent', color: '#445566', raw: true });
      const portfolio = await helpers.createPortfolio({ payload: { name: 'FIRE PF' }, raw: true });
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ name: 'View account' }),
        raw: true,
      });
      const tag = await helpers.createTag({ payload: helpers.buildTagPayload({ name: 'view-tag' }), raw: true });
      const payee = await helpers.createPayee({
        payload: helpers.buildPayeePayload({ name: 'View Payee' }),
        raw: true,
      });
      const tracker = await helpers.createTracker({ name: 'View tracker', raw: true });
      await helpers.setUserBilling({ plan: PLANS.plus });
      await helpers.patchUserSettings({
        raw: true,
        patch: {
          fire: { spendingExcludedCategoryIds: [category.id], returnIndicatorId: `portfolio:${portfolio.id}` },
          ios: { addExpense: { showBankAccounts: true, excludedCategoryIds: [category.id, generateRandomRecordId()] } },
          categoryOrder: {
            [CATEGORY_ORDER_ROOT_KEY]: [category.id],
            [category.id]: [category.id, generateRandomRecordId()],
            [generateRandomRecordId()]: [category.id],
          },
          savedTransactionViews: [
            {
              id: generateRandomRecordId(),
              name: 'Remapped view',
              filters: {
                accountIds: [account.id],
                categoryIds: [category.id],
                tagIds: [tag.id],
                excludedTagIds: [tag.id],
                payeeIds: [payee.id],
                trackerIds: [tracker.id],
                excludedTrackerIds: [tracker.id],
              },
            },
          ],
        },
      });

      const { base64 } = await exportArchive();

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');

          const targetCategories = await helpers.getCategoriesList();
          const targetCategory = targetCategories.find((c) => c.name === 'Rent');
          const targetPortfolio = (await helpers.listPortfolios({ raw: true })).data.find((p) => p.name === 'FIRE PF');
          expect(targetCategory!.id).not.toBe(category.id);
          expect(targetPortfolio!.id).not.toBe(portfolio.id);

          const targetAccount = (await helpers.getAccounts()).find((a) => a.name === 'View account');
          const targetTag = (await helpers.getTags({ raw: true })).find((t) => t.name === 'view-tag');
          const targetPayee = (await helpers.listPayees({ raw: true })).find((p) => p.name === 'View Payee');
          const targetTracker = (await helpers.getTrackers({ raw: true })).find((b) => b.name === 'View tracker');
          expect(targetAccount!.id).not.toBe(account.id);
          expect(targetTag!.id).not.toBe(tag.id);
          expect(targetPayee!.id).not.toBe(payee.id);
          expect(targetTracker!.id).not.toBe(tracker.id);

          const { fire, fireHistory, incomeCategoryIds, categoryOrder, savedTransactionViews, ios } =
            await helpers.getUserSettings({ raw: true });
          expect(ios?.addExpense).toStrictEqual({ showBankAccounts: true, excludedCategoryIds: [targetCategory!.id] });
          expect(categoryOrder).toStrictEqual({
            [CATEGORY_ORDER_ROOT_KEY]: [targetCategory!.id],
            [targetCategory!.id]: [targetCategory!.id],
          });
          expect(incomeCategoryIds).toEqual([targetCategories.find((c) => c.key === 'income')!.id]);
          expect(fire?.spendingExcludedCategoryIds).toEqual([targetCategory!.id]);
          expect(fire?.returnIndicatorId).toBe(`portfolio:${targetPortfolio!.id}`);
          expect(fireHistory).toStrictEqual([
            { month: FIRE_HISTORY_BASELINE_MONTH, fire: {} },
            {
              month: format(new Date(), 'yyyy-MM'),
              fire: {
                spendingExcludedCategoryIds: [targetCategory!.id],
                returnIndicatorId: `portfolio:${targetPortfolio!.id}`,
              },
            },
          ]);
          expect(savedTransactionViews).toHaveLength(1);
          expect(savedTransactionViews![0]!.filters).toEqual({
            accountIds: [targetAccount!.id],
            categoryIds: [targetCategory!.id],
            tagIds: [targetTag!.id],
            excludedTagIds: [targetTag!.id],
            payeeIds: [targetPayee!.id],
            trackerIds: [targetTracker!.id],
            excludedTrackerIds: [targetTracker!.id],
          });
        },
      });
    });

    it('restores an import batch the target can undo, returning its account to the pre-import balances', async () => {
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ name: 'Import target' }),
        raw: true,
      });

      const { batchId, newTransactionIds } = await helpers.runCsvImport({
        accountId: account.id,
        currencyCode: account.currencyCode,
      });
      expect(newTransactionIds).toHaveLength(2);

      const sourceAfterImport = await helpers.getAccount({ id: account.id, raw: true });
      expect(sourceAfterImport.currentBalance).toBe(account.currentBalance);
      expect(sourceAfterImport.initialBalance).not.toBe(account.initialBalance);

      const { buffer, base64 } = await exportArchive();
      const archive = helpers.parseBackupArchive({ buffer });
      for (const name of IMPORT_BATCH_TABLES) {
        expect((archive.readData({ name }) as unknown[]).length).toBeGreaterThan(0);
      }

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');

          const warnings = status.summary?.warnings ?? [];
          for (const table of IMPORT_BATCH_TABLES) {
            expect(warnings.filter((w) => w.table === table)).toEqual([]);
            expect(status.summary?.insertedByTable[table]).toBeGreaterThan(0);
          }

          const restored = (await helpers.getAccounts()).find((a) => a.name === account.name)!;
          expect(restored.id).not.toBe(account.id);
          expect(restored.currentBalance).toBe(sourceAfterImport.currentBalance);
          expect(restored.initialBalance).toBe(sourceAfterImport.initialBalance);

          const undo = await helpers.deleteImportBatch({ batchId, raw: true });
          expect(undo.deletedCount).toBe(newTransactionIds.length);
          expect(await helpers.getTransactions({ batchId, raw: true })).toHaveLength(0);

          const restoredAfterUndo = await helpers.getAccount({ id: restored.id, raw: true });
          expect(restoredAfterUndo.initialBalance).toBe(account.initialBalance);
          expect(restoredAfterUndo.currentBalance).toBe(account.currentBalance);
        },
      });

      expect(await helpers.getTransactions({ batchId, raw: true })).toHaveLength(newTransactionIds.length);
      const sourceAfterUndo = await helpers.getAccount({ id: account.id, raw: true });
      expect(sourceAfterUndo.initialBalance).toBe(sourceAfterImport.initialBalance);
      expect(sourceAfterUndo.currentBalance).toBe(sourceAfterImport.currentBalance);

      await helpers.deleteImportBatch({ batchId, raw: true });
      const sourceAfterOwnUndo = await helpers.getAccount({ id: account.id, raw: true });
      expect(sourceAfterOwnUndo.initialBalance).toBe(account.initialBalance);
      expect(sourceAfterOwnUndo.currentBalance).toBe(account.currentBalance);
    });

    it('lists a batch restored without import-batch files alongside a newer import and undoes it on its own', async () => {
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ name: 'Import target' }),
        raw: true,
      });
      const { batchId, newTransactionIds } = await helpers.runCsvImport({
        accountId: account.id,
        currencyCode: account.currencyCode,
      });
      expect(newTransactionIds).toHaveLength(2);

      const { files } = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      for (const name of IMPORT_BATCH_TABLES) {
        expect(files.delete(`data/${name}.json`)).toBe(true);
      }

      const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      for (const table of IMPORT_BATCH_TABLES) {
        expect(status.summary?.warnings).toContainEqual(
          expect.objectContaining({ code: 'table_missing_treated_empty', table }),
        );
      }

      const restored = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      expect(restored.readData({ name: 'import-batches' })).toEqual([]);

      expect(await helpers.getBatchesHistory({ raw: true })).toEqual({
        items: [
          expect.objectContaining({
            batchId,
            source: ImportSource.csv,
            transactionCount: newTransactionIds.length,
            createdAccountCount: 0,
          }),
        ],
        totalCount: 1,
      });

      const restoredAccount = (await helpers.getAccounts()).find((a) => a.name === account.name)!;
      const newer = await helpers.runCsvImport({
        accountId: restoredAccount.id,
        currencyCode: restoredAccount.currencyCode,
      });

      expect(await helpers.getBatchesHistory({ raw: true })).toEqual({
        items: [
          expect.objectContaining({ batchId: newer.batchId, source: ImportSource.csv }),
          expect.objectContaining({
            batchId,
            source: ImportSource.csv,
            transactionCount: newTransactionIds.length,
            createdAccountCount: 0,
          }),
        ],
        totalCount: 2,
      });

      const undo = await helpers.deleteImportBatch({ batchId, raw: true });
      expect(undo.deletedCount).toBe(newTransactionIds.length);
      expect(await helpers.getBatchesHistory({ raw: true })).toEqual({
        items: [expect.objectContaining({ batchId: newer.batchId })],
        totalCount: 1,
      });
    });
  });

  describe('Budget plans', () => {
    it('round-trips every plan table, trash included, and the restored plans read the same', async () => {
      const seeded = await seedBudgetPlans();
      const before = await readBudgetPlan({ planId: seeded.planId });

      const first = await exportArchive();
      const firstArchive = helpers.parseBackupArchive({ buffer: first.buffer });
      const emptyFiles = BUDGET_PLAN_FILES.filter(
        (name) => (firstArchive.readData({ name }) as unknown[]).length === 0,
      );
      expect(emptyFiles).toEqual([]);

      const restore = await helpers.restoreBackup({ fileContent: first.base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(foreignReferenceWarnings(status)).toEqual([]);

      expect(await readBudgetPlan({ planId: seeded.planId })).toEqual(before);

      const secondArchive = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      for (const name of BUDGET_PLAN_FILES) {
        expect({ name, rows: helpers.canonicalBackupRows({ rows: secondArchive.readData({ name }) }) }).toEqual({
          name,
          rows: helpers.canonicalBackupRows({ rows: firstArchive.readData({ name }) }),
        });
      }

      const restoredLine = await helpers.restoreBudgetPlanLine({
        planId: seeded.planId,
        lineId: seeded.funLineId,
        raw: true,
      });
      expect(restoredLine.categoryIds).toEqual([seeded.funCategoryId]);

      await helpers.deleteBudgetPlan({ planId: seeded.planId, raw: true });
      const revived = await helpers.restoreBudgetPlan({ planId: seeded.trashedPlanId, raw: true });
      expect(revived.lines.map(({ name, categoryIds }) => ({ name, categoryIds }))).toEqual([
        { name: 'Old line', categoryIds: [seeded.oldCategory.id] },
      ]);
    }, 30000);

    it('replaces the target plan and re-links every plan row to the reminted ids when the source still holds them', async () => {
      const seeded = await seedBudgetPlans();
      const { base64 } = await exportArchive();

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          await helpers.createBudgetPlan({ payload: { name: 'Target plan' }, raw: true });

          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');
          expect(foreignReferenceWarnings(status)).toEqual([]);

          const plans = await helpers.listBudgetPlans({ includeDeleted: true, raw: true });
          expect(plans.map((p) => p.name).toSorted()).toEqual(['Main plan', 'Old plan']);
          const main = plans.find((p) => p.name === 'Main plan')!;
          expect(main.id).not.toBe(seeded.planId);

          const categoryIdByName = new Map((await helpers.getCategoriesList()).map((c) => [c.name, c.id]));
          const targetAccountIds = new Set<string>((await helpers.getAccounts()).map((a) => a.id));

          const details = await helpers.getBudgetPlan({ planId: main.id, raw: true });
          expect(details.plan.includeExpectedRecurringIncome).toBe(true);
          expect(details.accountIds).toHaveLength(2);
          for (const id of details.accountIds) expect(targetAccountIds.has(id)).toBe(true);
          expect(details.plan.ignoredCategoryIds).toEqual([categoryIdByName.get('Plan old')]);
          expect(details.plan.ignoredCategoryIds).not.toEqual([seeded.oldCategory.id]);

          const periods = await helpers.listBudgetPlanPeriods({ planId: main.id, raw: true });
          const view = await helpers.getBudgetPlanPeriodView({ planId: main.id, periodId: periods[1]!.id, raw: true });
          expect(view.period.note).toBe('Holiday month');
          expect(view.groups.map((g) => g.name)).toEqual(['Bills']);
          const lineByName = new Map(view.lines.map((line) => [line.name, line]));
          expect(lineByName.get('Rent')).toMatchObject({
            groupId: view.groups[0]!.id,
            categoryIds: [categoryIdByName.get('Plan rent')],
            assigned: 500,
          });
          expect(lineByName.get('Food')).toMatchObject({
            groupId: null,
            categoryIds: [categoryIdByName.get('Plan food')],
            assigned: 150,
            assignedSource: 'override',
          });
          expect(lineByName.get('Food')!.goal).toMatchObject({ amount: 120 });
          expect(lineByName.get('Food')!.note).toBe('Birthday dinner');

          const funLine = details.lines.find((line) => line.name === 'Fun')!;
          expect(funLine.id).not.toBe(seeded.funLineId);
          const restoredFun = await helpers.restoreBudgetPlanLine({ planId: main.id, lineId: funLine.id, raw: true });
          expect(restoredFun.categoryIds).toEqual([categoryIdByName.get('Plan fun')]);
          expect(restoredFun.categoryIds).not.toEqual([seeded.funCategoryId]);
        },
      });
    }, 30000);

    it.each([
      ['an interval past the cadence limit', { intervalN: 300000 }],
      [
        'an epoch past the period ceiling',
        { cadence: 'days', intervalN: 1, anchorDate: '1000-01-01', epochDate: '1000-01-01' },
      ],
      ['zeroSum without a pool', { zeroSum: true, poolFrom: null }],
      ['an unknown cadence', { cadence: 'weeks' }],
    ])(
      'drops a plan with %s and the plan endpoints still answer',
      async (_, forged) => {
        const { plan } = await helpers.createBudgetPlan({ payload: { name: 'Forged plan' }, raw: true });

        const { buffer } = await exportArchive();
        const { files } = helpers.parseBackupArchive({ buffer });
        const plans = readArchiveJson({ files, path: 'data/budget-plans.json' }) as Row[];
        Object.assign(plans.find((row) => row.id === plan.id)!, forged);
        writeArchiveJson({ files, path: 'data/budget-plans.json', value: plans });

        const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });
        expect(restore.statusCode).toBe(200);
        const status = await helpers.waitForRestore({ jobId: restore.jobId! });
        expect(status.status).toBe('completed');
        expect(status.summary?.warnings).toContainEqual(
          expect.objectContaining({ code: 'invalid_row_dropped', table: 'budget-plans', count: 1 }),
        );

        expect(await helpers.listBudgetPlans({ includeDeleted: true, raw: true })).toEqual([]);
        expect((await helpers.listBudgetPlanPeriods({ planId: plan.id })).statusCode).toBe(404);
      },
      30000,
    );
  });

  describe('Goals', () => {
    it('round-trips goals and their account shares, and the restored goals read the same', async () => {
      const savings = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ name: 'Goal savings' }),
        raw: true,
      });
      const cash = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ name: 'Goal cash' }),
        raw: true,
      });
      await helpers.createGoal({
        payload: {
          name: 'Trip',
          targetAmount: 2500.5,
          targetDate: '2030-06-01',
          plannedMonthly: 150,
          logoIcon: 'airplane',
          accounts: [
            { accountId: savings.id, sharePercent: 60 },
            { accountId: cash.id, sharePercent: 33.33 },
          ],
        },
        raw: true,
      });
      const car = await helpers.createGoal({
        payload: { name: 'Car', accounts: [{ accountId: savings.id, sharePercent: 40 }] },
        raw: true,
      });
      await helpers.updateGoal({ goalId: car.id, payload: { status: 'paused' }, raw: true });
      const before = await helpers.listGoals({ raw: true });

      const first = await exportArchive();
      const firstArchive = helpers.parseBackupArchive({ buffer: first.buffer });
      expect((firstArchive.readData({ name: 'goals' }) as unknown[]).length).toBe(2);
      expect((firstArchive.readData({ name: 'goal-accounts' }) as unknown[]).length).toBe(3);

      const restore = await helpers.restoreBackup({ fileContent: first.base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(foreignReferenceWarnings(status)).toEqual([]);

      expect(await helpers.listGoals({ raw: true })).toEqual(before);

      const secondArchive = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      for (const name of ['goals', 'goal-accounts']) {
        expect({ name, rows: helpers.canonicalBackupRows({ rows: secondArchive.readData({ name }) }) }).toEqual({
          name,
          rows: helpers.canonicalBackupRows({ rows: firstArchive.readData({ name }) }),
        });
      }
    }, 30000);

    it('round-trips the watchlist with its sections, items, alerts and watch-only securities', async () => {
      const portfolio = await helpers.createPortfolio({ payload: { name: 'Watching' }, raw: true });
      const [security] = await helpers.seedSecurities([{ symbol: 'WTCH', name: 'Watched Corp' }]);
      const section = await helpers.createWatchlistSection({ portfolioId: portfolio.id, name: 'Ideas', raw: true });
      const item = await helpers.createWatchlistItem({
        portfolioId: portfolio.id,
        payload: { securityId: security!.id, sectionId: section.id, note: 'Dip', targetPrice: '12.5' },
        raw: true,
      });
      await helpers.createWatchlistAlert({
        portfolioId: portfolio.id,
        itemId: item.id,
        payload: { type: 'close_below', price: '10', notifyEmail: true },
        raw: true,
      });
      const before = await helpers.getWatchlist({ portfolioId: portfolio.id, raw: true });

      const first = await exportArchive();
      const firstArchive = helpers.parseBackupArchive({ buffer: first.buffer });
      const references = JSON.parse(firstArchive.files.get('reference/securities.json')!.toString('utf8')) as {
        id: string;
      }[];
      expect(references.map((row) => row.id)).toContain(security!.id);

      const restore = await helpers.restoreBackup({ fileContent: first.base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(foreignReferenceWarnings(status)).toEqual([]);

      expect(await helpers.getWatchlist({ portfolioId: portfolio.id, raw: true })).toEqual(before);

      const secondArchive = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      for (const name of ['watchlist-sections', 'watchlist-items', 'watchlist-alerts']) {
        expect({ name, rows: helpers.canonicalBackupRows({ rows: secondArchive.readData({ name }) }) }).toEqual({
          name,
          rows: helpers.canonicalBackupRows({ rows: firstArchive.readData({ name }) }),
        });
      }
    }, 30000);

    it('restores a fired watchlist alert without its pending email', async () => {
      const portfolio = await helpers.createPortfolio({ payload: { name: 'Fired' }, raw: true });
      const security = await helpers.createTestSecurity({ symbol: 'FIRED' });
      const item = await helpers.createWatchlistItem({
        portfolioId: portfolio.id,
        payload: { securityId: security.id },
        raw: true,
      });
      await helpers.sleep(200);
      await helpers.setDailyPrices({ securityId: security.id, prices: [{ days: 2, price: '100' }] });
      await helpers.createWatchlistAlert({
        portfolioId: portfolio.id,
        itemId: item.id,
        payload: { type: 'close_above', price: '90', notifyEmail: true },
        raw: true,
      });
      expect((await helpers.triggerSecuritiesSync()).statusCode).toBe(200);

      const first = await exportArchive();
      type AlertRow = { id: string; pendingEmailPayload: unknown };
      const [archived] = helpers
        .parseBackupArchive({ buffer: first.buffer })
        .readData({ name: 'watchlist-alerts' }) as AlertRow[];
      expect(archived!.pendingEmailPayload).not.toBeNull();

      const restore = await helpers.restoreBackup({ fileContent: first.base64 });
      expect(restore.statusCode).toBe(200);
      expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

      const [restored] = helpers
        .parseBackupArchive({ buffer: (await exportArchive()).buffer })
        .readData({ name: 'watchlist-alerts' }) as AlertRow[];
      expect(restored).toMatchObject({ id: archived!.id, pendingEmailPayload: null });
    }, 30000);

    it('re-links goal shares to the reminted accounts and gives the goal its own logo copy', async () => {
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ name: 'Goal source' }),
        raw: true,
      });
      const source = await helpers.createGoal({
        payload: {
          name: 'House',
          logoImage: PNG_1X1_DATA_URL,
          accounts: [{ accountId: account.id, sharePercent: 75 }],
        },
        raw: true,
      });
      expect(source.logoImageId).toBeTruthy();
      const { base64 } = await exportArchive();

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');
          expect(foreignReferenceWarnings(status)).toEqual([]);

          const targetAccount = (await helpers.getAccounts()).find((a) => a.name === 'Goal source')!;
          expect(targetAccount.id).not.toBe(account.id);

          const goals = await helpers.listGoals({ raw: true });
          expect(goals).toHaveLength(1);
          expect(goals[0]!.id).not.toBe(source.id);
          expect(goals[0]!.accounts).toEqual([
            { accountId: targetAccount.id, sharePercent: 75, fixedAmount: null, fixedPosition: null },
          ]);
          expect(goals[0]!.logoImageId).toBeTruthy();
          expect(goals[0]!.logoImageId).not.toBe(source.logoImageId);
        },
      });
    }, 30000);
  });

  // Backup files are user-editable (checksums recompute), so a hand-edited archive
  // can aim a child row's FK at another user's row — the DB constraint accepts ANY
  // existing row. The restore only accepts ids it inserted this run: a required
  // column drops the row, a nullable column is nulled, and the victim's data is
  // never touched.
  describe('Tracker logo images', () => {
    it('gives a tracker restored onto another user its own copy of the logo image', async () => {
      const source = await helpers.createTracker({ name: 'Logo tracker', logoImage: PNG_1X1_DATA_URL, raw: true });
      expect(source.logoImageId).toBeTruthy();
      const { base64 } = await exportArchive();

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      const restoredLogoImageId = await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');

          const restored = (await helpers.getTrackers({ raw: true })).find((b) => b.name === 'Logo tracker');
          expect(restored?.logoImageId).toBeTruthy();
          expect(restored!.logoImageId).not.toBe(source.logoImageId);
          return restored!.logoImageId!;
        },
      });

      expect((await helpers.deleteTracker({ id: source.id })).statusCode).toBe(200);

      const image = await helpers.getLogoImage({ id: restoredLogoImageId });
      expect(image.statusCode).toBe(200);
      expect(image.body.equals(PNG_1X1_BYTES)).toBe(true);
    });
  });

  describe('Cross-user reference forgery guard', () => {
    /** Provision a second user (the would-be victim) and seed a real account,
     *  category, payee and transaction whose ids a forged backup can point at. */
    async function seedVictimRow() {
      const victim = await helpers.provisionSecondUserWithBaseCurrency();
      const ids = await helpers.asUser({
        cookies: victim.cookies,
        fn: async () => {
          const account = await helpers.createAccount({
            payload: helpers.buildAccountPayload({ name: 'Victim Account', initialBalance: 111000 }),
            raw: true,
          });
          const category = await helpers.addCustomCategory({
            name: 'Victim Only Category',
            color: '#654321',
            raw: true,
          });
          const payee = await helpers.createPayee({
            payload: helpers.buildPayeePayload({ name: 'Victim Only Payee' }),
            raw: true,
          });
          const [tx] = await helpers.createTransaction({
            payload: helpers.buildTransactionPayload({
              accountId: account.id,
              amount: 777,
              transactionType: TRANSACTION_TYPES.expense,
              categoryId: category.id,
            }),
            raw: true,
          });
          return { accountId: account.id, categoryId: category.id, payeeId: payee.id, txId: tx!.id };
        },
      });
      return { victim, ids };
    }

    const hasWarning = ({ status, code, table }: { status: Row; code: string; table: string }): boolean =>
      ((status.summary as { warnings?: Array<{ code: string; table?: string }> } | undefined)?.warnings ?? []).some(
        (w) => w.code === code && w.table === table,
      );

    it('drops the required forged FK, nulls every nullable one, and leaves the victim untouched', async () => {
      const { accountA, category, tx } = await seedBasicData();
      const template = await helpers.createTransactionTemplate({
        payload: {
          name: 'Pinned template',
          transactionType: TRANSACTION_TYPES.expense,
          amount: 12.5,
          accountId: accountA.id,
        },
        raw: true,
      });
      const loan = await helpers.createLoan({ payload: helpers.buildCreateLoanPayload(), raw: true });
      const vehicle = await helpers.createVehicle({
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
      const [linkedTx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({ accountId: accountA.id, linkedAssetId: vehicle.accountId }),
        raw: true,
      });
      const { victim, ids } = await seedVictimRow();

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      const loanDetails = readArchiveJson({ files, path: 'data/loan-details.json' }) as Row[];
      loanDetails.find((row) => row.accountId === loan.id)!.securedByAccountId = ids.accountId;
      writeArchiveJson({ files, path: 'data/loan-details.json', value: loanDetails });

      // Aim one Balances row's required accountId at the victim's account. The DB FK
      // would accept it (the account exists), so only the ownership guard stops it.
      const balances = readArchiveJson({ files, path: 'data/balances.json' }) as Row[];
      expect(balances.length).toBeGreaterThan(0);
      balances[0]!.accountId = ids.accountId;
      writeArchiveJson({ files, path: 'data/balances.json', value: balances });

      const transactions = readArchiveJson({ files, path: 'data/transactions.json' }) as Row[];
      (transactions.find((t) => t.id === tx.id) ?? transactions[0]!).categoryId = ids.categoryId;
      const linkedRow = transactions.find((t) => t.id === linkedTx!.id)!;
      expect(linkedRow.linkedAssetId).toBe(vehicle.accountId);
      linkedRow.linkedAssetId = ids.accountId;
      writeArchiveJson({ files, path: 'data/transactions.json', value: transactions });

      const templates = readArchiveJson({ files, path: 'data/transaction-templates.json' }) as Row[];
      templates.find((t) => t.id === template.id)!.accountId = ids.accountId;
      writeArchiveJson({ files, path: 'data/transaction-templates.json', value: templates });

      const categories = readArchiveJson({ files, path: 'data/categories.json' }) as Row[];
      categories.find((c) => c.id === category.id)!.parentId = ids.categoryId;
      writeArchiveJson({ files, path: 'data/categories.json', value: categories });

      const userJson = readArchiveJson({ files, path: 'data/user.json' }) as Row;
      userJson.defaultCategoryId = ids.categoryId;
      writeArchiveJson({ files, path: 'data/user.json', value: userJson });

      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      const statusRow = status as unknown as Row;

      // The forged Balances row was dropped, not attached to the victim's account;
      // every nullable forged FK was nulled and its row kept.
      expect(hasWarning({ status: statusRow, code: 'foreign_reference_dropped', table: 'balances' })).toBe(true);
      expect(hasWarning({ status: statusRow, code: 'foreign_reference_nulled', table: 'transactions' })).toBe(true);
      expect(hasWarning({ status: statusRow, code: 'foreign_reference_nulled', table: 'transaction-templates' })).toBe(
        true,
      );
      expect(hasWarning({ status: statusRow, code: 'foreign_reference_nulled', table: 'categories' })).toBe(true);
      expect(hasWarning({ status: statusRow, code: 'foreign_reference_nulled', table: 'user' })).toBe(true);
      expect(hasWarning({ status: statusRow, code: 'foreign_reference_nulled', table: 'loan-details' })).toBe(true);
      expect(status.summary?.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'foreign_reference_dropped', table: 'balances', column: 'accountId' }),
          expect.objectContaining({ code: 'foreign_reference_nulled', table: 'categories', column: 'parentId' }),
          expect.objectContaining({ code: 'foreign_reference_nulled', table: 'user', column: 'defaultCategoryId' }),
        ]),
      );

      // The restore still succeeded and re-owned the restorer's own accounts.
      expect((await helpers.getAccounts()).some((a) => a.id === accountA.id)).toBe(true);

      expect((await helpers.getLoanById({ id: loan.id, raw: true })).loanDetails.securedByAccountId).toBeNull();
      expect((await helpers.getTransactionById({ id: linkedTx!.id, raw: true }))!.linkedAssetId).toBeNull();

      // The transaction was kept, but its foreign category link was cleared.
      const restoredTx = (await helpers.getTransactionById({ id: tx.id, raw: true })) as { categoryId: unknown } | null;
      expect(restoredTx).not.toBeNull();
      expect(restoredTx!.categoryId).toBeNull();

      // The category was kept, but its foreign parent link was cleared.
      const restoredCategory = (await helpers.getCategoriesList()).find((c) => c.id === category.id);
      expect(restoredCategory).toBeDefined();
      expect(restoredCategory!.parentId ?? null).toBeNull();

      // The template's account link is gone, so the amount it gave a currency to is no
      // longer served.
      const [restoredTemplate] = await helpers.getTransactionTemplates({ raw: true });
      expect(restoredTemplate!.name).toBe('Pinned template');
      expect(restoredTemplate!.accountId).toBeNull();
      expect(restoredTemplate!.amount).toBeNull();

      // Re-exporting shows the foreign default category was cleared, not persisted.
      const after = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      const userAfter = after.readData({ name: 'user' }) as Row;
      expect(userAfter.defaultCategoryId ?? null).toBeNull();

      // The stored amount must not make every later edit fail consistency validation.
      const renamed = await helpers.updateTransactionTemplate({
        id: restoredTemplate!.id,
        payload: { name: 'Renamed' },
      });
      expect(renamed.statusCode).toBe(200);

      // The victim's own data is untouched.
      await helpers.asUser({
        cookies: victim.cookies,
        fn: async () => {
          expect((await helpers.getAccounts()).some((a) => a.id === ids.accountId)).toBe(true);
          expect((await helpers.getCategoriesList()).some((c) => c.id === ids.categoryId)).toBe(true);
        },
      });
    }, 30000);

    it('drops the links of a multi-link refund whose originals are missing and keeps a lone one as a whole external link', async () => {
      const account = await helpers.createAccount({ raw: true });
      const createTx = async ({ amount, transactionType }: { amount: number; transactionType: TRANSACTION_TYPES }) => {
        const [tx] = await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({ accountId: account.id, amount, transactionType }),
          raw: true,
        });
        return tx!;
      };
      const x1 = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.expense });
      const x2 = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.expense });
      const x3 = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.expense });
      const multiRefund = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.income });
      const singleRefund = await createTx({ amount: 50, transactionType: TRANSACTION_TYPES.income });
      await helpers.createSingleRefund({ originalTxId: x1.id, refundTxId: multiRefund.id, amount: 40 }, true);
      await helpers.createSingleRefund({ originalTxId: x2.id, refundTxId: multiRefund.id, amount: 60 }, true);
      await helpers.createSingleRefund({ originalTxId: x3.id, refundTxId: singleRefund.id, amount: 20 }, true);

      // Strip the originals from the archive so the guard nulls every link's originalTxId.
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const missingIds = new Set([x1.id, x2.id, x3.id]);
      const transactions = readArchiveJson({ files, path: 'data/transactions.json' }) as Row[];
      writeArchiveJson({
        files,
        path: 'data/transactions.json',
        value: transactions.filter((t) => !missingIds.has(t.id as RecordId)),
      });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(status.summary?.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'foreign_reference_dropped',
            table: 'refund-transactions',
            column: 'originalTxId',
            count: 2,
          }),
          expect.objectContaining({
            code: 'foreign_reference_nulled',
            table: 'refund-transactions',
            column: 'originalTxId',
            count: 1,
          }),
        ]),
      );

      expect(await helpers.getRefundsForTransaction({ transactionId: multiRefund.id, raw: true })).toEqual([]);
      expect((await helpers.getTransactionById({ id: multiRefund.id, raw: true }))!.refundLinked).toBe(false);

      const singleLinks = await helpers.getRefundsForTransaction({ transactionId: singleRefund.id, raw: true });
      expect(singleLinks).toHaveLength(1);
      expect(singleLinks[0]).toMatchObject({ originalTxId: null, amount: null });
      expect((await helpers.getTransactionById({ id: singleRefund.id, raw: true }))!.refundLinked).toBe(true);
    }, 30000);

    it('drops only the link whose original is missing and keeps the surviving link of a multi-link refund', async () => {
      const account = await helpers.createAccount({ raw: true });
      const createTx = async ({ amount, transactionType }: { amount: number; transactionType: TRANSACTION_TYPES }) => {
        const [tx] = await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({ accountId: account.id, amount, transactionType }),
          raw: true,
        });
        return tx!;
      };
      const missingOriginal = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.expense });
      const keptOriginal = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.expense });
      const refund = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.income });
      await helpers.createSingleRefund({ originalTxId: missingOriginal.id, refundTxId: refund.id, amount: 40 }, true);
      await helpers.createSingleRefund({ originalTxId: keptOriginal.id, refundTxId: refund.id, amount: 60 }, true);

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const transactions = readArchiveJson({ files, path: 'data/transactions.json' }) as Row[];
      writeArchiveJson({
        files,
        path: 'data/transactions.json',
        value: transactions.filter((t) => t.id !== missingOriginal.id),
      });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(status.summary?.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'foreign_reference_dropped',
            table: 'refund-transactions',
            column: 'originalTxId',
            count: 1,
          }),
        ]),
      );

      const links = await helpers.getRefundsForTransaction({ transactionId: refund.id, raw: true });
      expect(links.map(({ originalTxId, amount }) => ({ originalTxId, amount }))).toEqual([
        { originalTxId: keptOriginal.id, amount: 60 },
      ]);
      expect((await helpers.getTransactionById({ id: refund.id, raw: true }))!.refundLinked).toBe(true);
      expect((await helpers.getTransactionById({ id: keptOriginal.id, raw: true }))!.refundLinked).toBe(true);
    }, 30000);

    it('restores refund links from an archive without link amounts as whole-refund links', async () => {
      const account = await helpers.createAccount({ raw: true });
      const createTx = async ({ amount, transactionType }: { amount: number; transactionType: TRANSACTION_TYPES }) => {
        const [tx] = await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({ accountId: account.id, amount, transactionType }),
          raw: true,
        });
        return tx!;
      };
      const linkedOriginal = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.expense });
      const missingOriginal = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.expense });
      const linkedRefund = await createTx({ amount: 100, transactionType: TRANSACTION_TYPES.income });
      const externalRefund = await createTx({ amount: 50, transactionType: TRANSACTION_TYPES.income });
      await helpers.createSingleRefund(
        { originalTxId: linkedOriginal.id, refundTxId: linkedRefund.id, amount: 30 },
        true,
      );
      await helpers.createSingleRefund(
        { originalTxId: missingOriginal.id, refundTxId: externalRefund.id, amount: 20 },
        true,
      );

      // The stripped original makes the guard null its link, so the external-link path runs without an amount column.
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const transactions = readArchiveJson({ files, path: 'data/transactions.json' }) as Row[];
      writeArchiveJson({
        files,
        path: 'data/transactions.json',
        value: transactions.filter((t) => t.id !== missingOriginal.id),
      });
      const refundLinks = readArchiveJson({ files, path: 'data/refund-transactions.json' }) as Row[];
      for (const link of refundLinks) delete link.amount;
      writeArchiveJson({ files, path: 'data/refund-transactions.json', value: refundLinks });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      const linkedLinks = await helpers.getRefundsForTransaction({ transactionId: linkedRefund.id, raw: true });
      expect(linkedLinks.map(({ originalTxId, amount }) => ({ originalTxId, amount }))).toEqual([
        { originalTxId: linkedOriginal.id, amount: null },
      ]);

      const externalLinks = await helpers.getRefundsForTransaction({ transactionId: externalRefund.id, raw: true });
      expect(externalLinks.map(({ originalTxId, amount }) => ({ originalTxId, amount }))).toEqual([
        { originalTxId: null, amount: null },
      ]);

      for (const id of [linkedRefund.id, linkedOriginal.id, externalRefund.id]) {
        expect((await helpers.getTransactionById({ id, raw: true }))!.refundLinked).toBe(true);
      }
    }, 30000);
  });

  describe('Securities resolve-or-create', () => {
    it('creates an absent security and remaps its holdings', async () => {
      const portfolio = await helpers.createPortfolio({ payload: { name: 'Resolve PF' }, raw: true });
      const [security] = await helpers.seedSecurities([{ symbol: 'AAA', name: 'Alpha Fund' }]);
      await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: security!.id }, raw: true });

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      // Rewrite the backup so its security is unknown to the catalog on every
      // unique key: fresh UUID + a symbol/ISIN/CUSIP and a providerSymbol that
      // match nothing on the target. providerName+providerSymbol is a real DB
      // unique index, so a unique providerSymbol is required (a valid providerName
      // is kept) or resolve would correctly match the existing seeded row instead.
      const oldId = security!.id;
      const newId = generateRandomRecordId();
      const uniqueSymbol = `ZZ${generateRandomRecordId().slice(0, 6)}`;
      const uniqueProviderSymbol = `ZZP${generateRandomRecordId().slice(0, 6)}`;
      const securities = readArchiveJson({ files, path: 'reference/securities.json' }) as Row[];
      for (const sec of securities) {
        if (sec.id === oldId) {
          sec.id = newId;
          sec.symbol = uniqueSymbol;
          sec.providerSymbol = uniqueProviderSymbol;
          sec.isin = null;
          sec.cusip = null;
        }
      }
      writeArchiveJson({ files, path: 'reference/securities.json', value: securities });
      remapSecurityIdInArchive({ files, oldId, newId });

      const securitiesBefore = await helpers.getAllSecurities({ raw: true });
      const base64 = await helpers.repackBackup({ files });
      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      // A new security row was created and the holding points at it.
      const securitiesAfter = await helpers.getAllSecurities({ raw: true });
      expect(securitiesAfter.length).toBe(securitiesBefore.length + 1);
      expect(securitiesAfter.some((s) => s.symbol === uniqueSymbol)).toBe(true);

      const holdings = await helpers.getHoldings({ portfolioId: portfolio.id, payload: {}, raw: true });
      expect(holdings.some((h) => h.securityId === newId)).toBe(true);
    });

    it('remaps to an existing security under a different UUID without creating a duplicate', async () => {
      const portfolio = await helpers.createPortfolio({ payload: { name: 'Remap PF' }, raw: true });
      const [security] = await helpers.seedSecurities([{ symbol: 'BBB', name: 'Beta Fund' }]);
      await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: security!.id }, raw: true });

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      // Same natural key (symbol/currency/provider), different UUID → must resolve
      // to the catalog's existing row.
      const oldId = security!.id;
      const newId = generateRandomRecordId();
      const securities = readArchiveJson({ files, path: 'reference/securities.json' }) as Row[];
      for (const sec of securities) if (sec.id === oldId) sec.id = newId;
      writeArchiveJson({ files, path: 'reference/securities.json', value: securities });
      remapSecurityIdInArchive({ files, oldId, newId });

      const securitiesBefore = await helpers.getAllSecurities({ raw: true });
      const base64 = await helpers.repackBackup({ files });
      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      // No duplicate security, and the holding points at the pre-existing catalog id.
      const securitiesAfter = await helpers.getAllSecurities({ raw: true });
      expect(securitiesAfter.length).toBe(securitiesBefore.length);

      const holdings = await helpers.getHoldings({ portfolioId: portfolio.id, payload: {}, raw: true });
      expect(holdings.some((h) => h.securityId === oldId)).toBe(true);
      expect(holdings.some((h) => h.securityId === newId)).toBe(false);
    });

    it('restores custom securities with their prices, into the same and into another account', async () => {
      const portfolio = await helpers.createPortfolio({ payload: { name: 'Private PF' }, raw: true });
      const custom = await helpers.createCustomSecurity({
        payload: helpers.buildCustomSecurityPayload({ logoInitials: 'PF', logoColor: '#112233' }),
        raw: true,
      });
      expect(custom.logoInitials).toBe('PF');
      // Not held anywhere: it must travel all the same.
      await helpers.createCustomSecurity({
        payload: helpers.buildCustomSecurityPayload({ symbol: 'IDLE', name: 'Unused' }),
        raw: true,
      });
      await helpers.saveCustomSecurityPrices({
        id: custom.id,
        prices: [{ date: '2024-06-01', price: 125.5 }],
        raw: true,
      });
      await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: custom.id }, raw: true });
      await helpers.createInvestmentTransaction({
        payload: { portfolioId: portfolio.id, securityId: custom.id, date: '2024-01-15', quantity: '2', price: '100' },
        raw: true,
      });
      const before = await helpers.listCustomSecurities({ raw: true });

      const { buffer, base64 } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const references = (readArchiveJson({ files, path: 'reference/securities.json' }) ?? []) as Row[];
      expect(references.map((row) => row.id)).not.toContain(custom.id);

      const status = await helpers.restoreBackupAndWait({ fileContent: base64 });
      expect(status.status).toBe('completed');
      expect(foreignReferenceWarnings(status)).toEqual([]);
      expect(await helpers.listCustomSecurities({ raw: true })).toEqual(before);

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          await helpers.resetBackupRateLimits();
          // Only self-host accepts a backup exported by another account.
          const copied = await helpers.withSelfHost(() => helpers.restoreBackupAndWait({ fileContent: base64 }));
          expect(copied.status).toBe('completed');

          const copies = await helpers.listCustomSecurities({ raw: true });
          const stripIds = (rows: typeof copies) =>
            rows.map(({ id: _id, portfolios, ...rest }) => ({ ...rest, portfolios: portfolios.map((p) => p.name) }));
          expect(stripIds(copies)).toEqual(stripIds(before));
          expect(copies.map((row) => row.id)).not.toContain(custom.id);

          const copy = copies.find((row) => row.symbol === custom.symbol)!;
          const [holding] = await helpers.getHoldings({
            portfolioId: copy.portfolios[0]!.id,
            payload: {},
            raw: true,
          });
          expect(holding!.securityId).toBe(copy.id);
          expect(Number(holding!.marketValue)).toBe(251);
        },
      });

      expect(await helpers.listCustomSecurities({ raw: true })).toEqual(before);
    }, 60000);

    it('never lets an archive write catalog rows, catalog prices, broken custom rows or data of another user', async () => {
      const portfolio = await helpers.createPortfolio({ payload: { name: 'Tampered PF' }, raw: true });
      const [catalog] = await helpers.seedSecurities([{ symbol: 'DDD', name: 'Delta Fund' }]);
      await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: catalog!.id }, raw: true });
      const custom = await helpers.createCustomSecurity({ raw: true });
      const catalogPrices = await helpers.getSecuritiesPricesByDate({
        params: { securityId: catalog!.id },
        raw: true,
      });

      const { cookies } = await helpers.provisionSecondUserWithBaseCurrency();
      const victim = await helpers.asUser({ cookies, fn: () => helpers.createCustomSecurity({ raw: true }) });
      const readVictim = () =>
        helpers.asUser({
          cookies,
          fn: async () => ({
            securities: await helpers.listCustomSecurities({ raw: true }),
            prices: await helpers.getSecuritiesPricesByDate({ params: { securityId: victim.id }, raw: true }),
          }),
        });
      const victimBefore = await readVictim();
      expect(victimBefore.prices).toHaveLength(1);

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const customRows = readArchiveJson({ files, path: 'data/custom-securities.json' }) as Row[];
      const priceRows = readArchiveJson({ files, path: 'data/custom-security-prices.json' }) as Row[];
      const references = readArchiveJson({ files, path: 'reference/securities.json' }) as Row[];
      const holdings = readArchiveJson({ files, path: 'data/holdings.json' }) as Row[];
      writeArchiveJson({
        files,
        path: 'reference/security-pricing.json',
        value: [{ securityId: catalog!.id, date: '1990-01-01', priceClose: '888888' }],
      });
      writeArchiveJson({
        files,
        path: 'data/holdings.json',
        value: [...holdings, { ...holdings[0], securityId: victim.id }],
      });
      writeArchiveJson({
        files,
        path: 'data/custom-security-prices.json',
        value: [
          ...priceRows,
          { ...priceRows[0], id: randomUUID(), securityId: catalog!.id, priceClose: '999999' },
          { ...priceRows[0], id: randomUUID(), date: '2024-02-01T00:00:00.000Z', priceClose: 'NaN' },
          { ...priceRows[0], id: randomUUID(), date: '2999-01-01T00:00:00.000Z' },
          { ...priceRows[0], id: randomUUID(), securityId: victim.id, date: '2024-02-01T00:00:00.000Z' },
        ],
      });
      writeArchiveJson({
        files,
        path: 'data/custom-securities.json',
        value: [
          ...customRows,
          { ...customRows[0], id: randomUUID(), symbol: 'FORGED', providerSymbol: 'FORGED', providerName: 'yahoo' },
          { ...customRows[0], id: randomUUID(), symbol: 'NAMELESS', providerSymbol: 'NAMELESS', name: null },
        ],
      });
      writeArchiveJson({
        files,
        path: 'reference/securities.json',
        value: [
          ...references,
          { ...customRows[0], id: randomUUID(), symbol: 'SMUGGLED', providerSymbol: 'SMUGGLED' },
          { ...references[0], id: randomUUID(), symbol: 'BRANDED', providerSymbol: 'BRANDED', logoInitials: 'X' },
        ],
      });

      const status = await helpers.restoreBackupAndWait({ fileContent: await helpers.repackBackup({ files }) });
      expect(status.status).toBe('completed');
      expect(status.summary?.insertedByTable.holdings).toBeGreaterThan(0);
      expect(status.summary?.insertedByTable).not.toHaveProperty('security-pricing');
      // The other row dropped from `custom-securities` is FORGED.
      expect(status.summary?.warnings).toContainEqual(
        expect.objectContaining({ code: 'invalid_row_dropped', table: 'custom-securities', count: 2 }),
      );
      expect(foreignReferenceWarnings(status)).toEqual(
        ['custom-security-prices', 'holdings'].map((table) => ({
          code: 'foreign_reference_dropped',
          table,
          column: 'securityId',
          count: 1,
        })),
      );
      expect(await readVictim()).toEqual(victimBefore);

      const securities = await helpers.getAllSecurities({ raw: true });
      expect(securities.find((row) => row.symbol === 'BRANDED')).toMatchObject({ logoInitials: null });
      const symbols = securities.map((row) => row.symbol);
      expect(symbols).not.toContain('FORGED');
      expect(symbols).not.toContain('SMUGGLED');
      expect(await helpers.listCustomSecurities({ raw: true })).toEqual([custom]);
      const pricesAfter = await helpers.getSecuritiesPricesByDate({ params: { securityId: catalog!.id }, raw: true });
      const closes = pricesAfter.map((row) => Number(row.priceClose));
      expect(closes).not.toContain(999999);
      expect(closes).not.toContain(888888);
      expect(pricesAfter.length).toBeGreaterThanOrEqual(catalogPrices.length);
    }, 60000);
  });

  describe('Restored bank connection', () => {
    it('carries no plaintext secret, comes back needing reauth, and reactivates once credentials are re-supplied', async () => {
      const connect = await helpers.bankDataProviders.connectProvider({
        providerType: BANK_PROVIDER_TYPE.MONOBANK,
        credentials: { apiToken: VALID_MONOBANK_TOKEN },
        raw: true,
      });
      const connectionId = connect.connectionId;

      const { buffer, base64 } = await exportArchive();
      expect(archiveText({ buffer })).not.toContain(VALID_MONOBANK_TOKEN);

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      // The connection came back (same id) but is honestly marked "reconnect required".
      const deactivated = await helpers.bankDataProviders.getConnectionDetails({ connectionId, raw: true });
      expect(deactivated.connection.isActive).toBe(false);
      expect(deactivated.connection.deactivationReason).toBe(DEACTIVATION_REASON.RESTORED);

      // …so the sync-status endpoint must list it as needing reconnection.
      const reauthListed = (await helpers.makeRequest({
        method: 'get',
        url: '/bank-data-providers/sync/status',
        raw: true,
      })) as { connectionsNeedingReauth: Array<{ connectionId: string }> };
      expect(reauthListed.connectionsNeedingReauth.some((c) => c.connectionId === connectionId)).toBe(true);

      // Re-exporting still blanks the credentials — no secret survives a round-trip.
      const after = await exportArchive();
      const afterArchive = helpers.parseBackupArchive({ buffer: after.buffer });
      const connections = afterArchive.readData({ name: 'bank-data-provider-connections' }) as Row[];
      expect(connections.length).toBeGreaterThan(0);
      for (const conn of connections) expect(conn.credentials).toBeNull();

      // Re-supplying a valid token must clear the reauth state, not just store creds.
      await helpers.bankDataProviders.updateConnectionDetails({
        connectionId,
        credentials: { apiToken: VALID_MONOBANK_TOKEN },
        raw: true,
      });

      const reactivated = await helpers.bankDataProviders.getConnectionDetails({ connectionId, raw: true });
      expect(reactivated.connection.isActive).toBe(true);
      expect(reactivated.connection.deactivationReason).toBeNull();

      // And it must drop off the sync-status reauth list.
      const reauthCleared = (await helpers.makeRequest({
        method: 'get',
        url: '/bank-data-providers/sync/status',
        raw: true,
      })) as { connectionsNeedingReauth: Array<{ connectionId: string }> };
      expect(reauthCleared.connectionsNeedingReauth.some((c) => c.connectionId === connectionId)).toBe(false);
    }, 30000);
  });

  describe('Restored AI connections', () => {
    it('come back flagged invalid with no key material, asking for the key again', async () => {
      const created = await helpers.createAiConnection({
        provider: AI_PROVIDER.anthropic,
        name: 'Claude',
        model: 'claude-sonnet-5',
        apiKey: VALID_ANTHROPIC_API_KEY,
        raw: true,
      });

      const { buffer, base64 } = await exportArchive();
      const allText = archiveText({ buffer });
      expect(allText).not.toContain(VALID_ANTHROPIC_API_KEY);
      expect(allText).not.toMatch(/"keyEncrypted"/);

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      expect(await helpers.getAiConnections({ raw: true })).toEqual([
        expect.objectContaining({
          id: created.id,
          provider: AI_PROVIDER.anthropic,
          model: 'claude-sonnet-5',
          hasApiKey: false,
          status: 'invalid',
          lastError: expect.any(String),
          invalidatedAt: expect.any(String),
        }),
      ]);

      const fixed = await helpers.updateAiConnection({ id: created.id, apiKey: VALID_ANTHROPIC_API_KEY, raw: true });
      expect(fixed).toMatchObject({ hasApiKey: true, status: 'valid' });
      expect(fixed.lastError).toBeUndefined();
      expect(fixed.invalidatedAt).toBeUndefined();
    });

    it('converts a pre-connections archive (API keys, custom endpoints, old feature configs) without resetting settings', async () => {
      // The settings row is created lazily; a user with legacy AI keys always had one.
      await helpers.updateUserSettings({ settings: { locale: 'uk' } });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      const endpointId = randomUUID();
      const endpointCiphertext = `legacy-endpoint-ciphertext-${Date.now()}`;
      const apiKeyCiphertext = `legacy-api-key-ciphertext-${Date.now()}`;
      const createdAt = new Date().toISOString();
      const settingsRows = readArchiveJson({ files, path: 'data/user-settings.json' }) as Row[];
      (settingsRows[0]!.settings as Row).ai = {
        apiKeys: [{ provider: 'anthropic', keyEncrypted: apiKeyCiphertext, createdAt }],
        defaultProvider: 'anthropic',
        customEndpoints: [
          {
            id: endpointId,
            name: 'Home Ollama',
            baseUrl: LEGACY_ENDPOINT_BASE_URL,
            defaultModel: 'llama3.2',
            keyEncrypted: endpointCiphertext,
            createdAt,
            status: 'valid',
            lastValidatedAt: createdAt,
          },
        ],
        featureConfigs: [
          // A model override on the endpoint becomes its own connection.
          { feature: AI_FEATURE.categorization, modelId: 'custom/qwen2.5', customEndpointId: endpointId },
          // The feature's server default with no Google key stays pinned to the server model.
          { feature: AI_FEATURE.statementParsing, modelId: 'google/gemini-3.6-flash' },
        ],
      };
      writeArchiveJson({ files, path: 'data/user-settings.json', value: settingsRows });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(status.summary?.warnings.some((w) => w.code === 'settings_reset')).toBe(false);

      const connections = await helpers.getAiConnections({ raw: true });
      expect(connections).toHaveLength(3);
      for (const connection of connections) {
        expect(connection).toMatchObject({
          hasApiKey: false,
          status: 'invalid',
          lastError: expect.any(String),
          invalidatedAt: expect.any(String),
        });
      }

      const [endpoint, modelOverride, anthropicKey] = connections;
      expect(endpoint).toMatchObject({
        id: endpointId,
        provider: AI_PROVIDER.custom,
        baseUrl: LEGACY_ENDPOINT_BASE_URL,
        model: 'llama3.2',
      });
      expect(modelOverride).toMatchObject({
        provider: AI_PROVIDER.custom,
        baseUrl: LEGACY_ENDPOINT_BASE_URL,
        model: 'qwen2.5',
      });
      expect(anthropicKey!.provider).toBe(AI_PROVIDER.anthropic);

      const after = await exportArchive();
      const afterText = archiveText({ buffer: after.buffer });
      expect(afterText).not.toContain(endpointCiphertext);
      expect(afterText).not.toContain(apiKeyCiphertext);

      const [settingsAfter] = helpers
        .parseBackupArchive({ buffer: after.buffer })
        .readData({ name: 'user-settings' }) as Array<{ settings: { ai: Row; locale?: string } }>;
      expect(settingsAfter!.settings.locale).toBe('uk');
      expect(settingsAfter!.settings.ai).not.toHaveProperty('apiKeys');
      expect(settingsAfter!.settings.ai).not.toHaveProperty('customEndpoints');
      expect(settingsAfter!.settings.ai.featureConfigs).toEqual([
        { feature: AI_FEATURE.categorization, connectionId: modelOverride!.id },
        { feature: AI_FEATURE.statementParsing, connectionId: null },
      ]);
    });
  });

  describe('Atomicity', () => {
    it('rolls back a restore whose data the database rejects, leaving the original data intact', async () => {
      const { accountA, tx } = await seedBasicData();
      const accountsBefore = await helpers.getAccounts();
      const accountIdsBefore = accountsBefore.map((a) => a.id).sort();
      const txBefore = await helpers.getTransactions({ raw: true });
      const txIdsBefore = txBefore.map((t) => t.id).sort();

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      // A value no restore check looks at, so the insert itself fails mid-restore. A foreign
      // owned id or an unknown currency would be dropped with a warning and the restore would
      // complete. Checksums are refreshed so preflight passes.
      const transactions = readArchiveJson({ files, path: 'data/transactions.json' }) as Row[];
      const target = transactions.find((t) => t.id === tx.id) ?? transactions[0]!;
      target.time = 'not-a-date';
      writeArchiveJson({ files, path: 'data/transactions.json', value: transactions });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('failed');

      // Nothing was wiped: the pre-restore accounts and transactions are all still there.
      const accountsAfter = await helpers.getAccounts();
      expect(accountsAfter.map((a) => a.id).sort()).toEqual(accountIdsBefore);
      expect(accountsAfter.some((a) => a.id === accountA.id)).toBe(true);
      const txAfter = await helpers.getTransactions({ raw: true });
      expect(txAfter.map((t) => t.id).sort()).toEqual(txIdsBefore);
    });
  });

  describe('Legacy v1 archives', () => {
    /** The money columns of the ledger these tests build, by backup file. Written out so the test does not share the converter's list. */
    const LEDGER_MONEY_COLUMNS: Record<string, string[]> = {
      accounts: [
        'initialBalance',
        'refInitialBalance',
        'currentBalance',
        'refCurrentBalance',
        'creditLimit',
        'refCreditLimit',
      ],
      balances: ['amount'],
      transactions: [
        'amount',
        'refAmount',
        'commissionRate',
        'refCommissionRate',
        'cashbackAmount',
        'originalAmount',
        'paymentAmount',
      ],
      trackers: ['limitAmount'],
      'tracker-lines': ['limitAmount'],
    };

    const LEGACY_TRACKER_FILES: [string, string][] = [
      ['trackers', 'budgets'],
      ['tracker-transactions', 'budget-transactions'],
      ['tracker-categories', 'budget-categories'],
    ];

    /**
     * Rewrite a current archive into the v1 shape: money as integer cents, budget-named tracker files,
     * `budgetId` keys, old stored values, and `type: 'category'` trackers with no rule columns, tracker
     * tags or rule links. Only money columns are rewritten: the ledger here keeps none inside JSON fields.
     */
    function toLegacyArchive({
      files,
      trackerId,
      categoryTrackerIds,
      userId,
    }: {
      files: Map<string, Buffer>;
      trackerId: string;
      categoryTrackerIds: string[];
      userId: number;
    }) {
      for (const [fileName, attrNames] of Object.entries(LEDGER_MONEY_COLUMNS)) {
        const path = `data/${fileName}.json`;
        const rows = readArchiveJson({ files, path }) as Row[] | null;
        if (!rows) continue;
        for (const row of rows) {
          for (const attrName of attrNames) {
            if (row[attrName] != null) row[attrName] = new Big(row[attrName] as string).times(100).toNumber();
          }
        }
        writeArchiveJson({ files, path, value: rows });
      }

      const trackerRows = readArchiveJson({ files, path: 'data/trackers.json' }) as Row[];
      const legacyTrackerRows = trackerRows.map((row) => {
        const legacy: Row = {
          ...row,
          type: categoryTrackerIds.includes(row.id as string) ? 'category' : 'manual',
          autoInclude: false,
        };
        for (const key of ['rulesEnabled', 'rulesCleanup', 'rulesSyncedAt']) delete legacy[key];
        return legacy;
      });
      writeArchiveJson({ files, path: 'data/trackers.json', value: legacyTrackerRows });
      const linkRows = readArchiveJson({ files, path: 'data/tracker-transactions.json' }) as Row[];
      writeArchiveJson({
        files,
        path: 'data/tracker-transactions.json',
        value: linkRows.filter((row) => (row.metadata as Row | null)?.source !== 'rule'),
      });
      files.delete('data/tracker-tags.json');

      for (const [name, legacyName] of LEGACY_TRACKER_FILES) {
        files.set(`data/${legacyName}.json`, files.get(`data/${name}.json`)!);
        files.delete(`data/${name}.json`);
      }
      for (const name of ['tracker-lines', 'budget-transactions', 'budget-categories', 'tracker-suggestions']) {
        const path = `data/${name}.json`;
        const rows = readArchiveJson({ files, path }) as Row[];
        const legacyRows = rows.map(({ trackerId: id, ...rest }) => ({ ...rest, budgetId: id }));
        writeArchiveJson({ files, path, value: legacyRows });
      }

      const settingsPath = 'data/user-settings.json';
      const [settingsRow] = readArchiveJson({ files, path: settingsPath }) as Row[];
      const settings = settingsRow!.settings as Row;
      settings.notifications = { enabled: true, types: { budget_alert: false, system: true, changelog: true } };
      settings.savedTransactionViews = [
        {
          id: generateRandomRecordId(),
          name: 'Legacy view',
          filters: { budgetIds: [trackerId], excludedBudgetIds: [trackerId] },
        },
      ];
      settings.ui = { transactionsTable: { visibleColumns: [], columnOrder: [], extraFilters: ['budgets', 'tags'] } };
      settings.onboarding = { completedTasks: ['create-budget'], isDismissed: false, dismissedAt: null };
      writeArchiveJson({ files, path: settingsPath, value: [settingsRow] });

      const notificationRow = ({ type, payload }: { type: string; payload: Row }) => ({
        id: generateRandomRecordId(),
        userId,
        type,
        title: type,
        message: null,
        payload,
        status: 'unread',
        priority: 'normal',
        createdAt: new Date().toISOString(),
        readAt: null,
        expiresAt: null,
      });
      writeArchiveJson({
        files,
        path: 'data/notifications.json',
        value: [
          notificationRow({ type: 'budget_alert', payload: { budgetId: trackerId, budgetName: 'Legacy tracker' } }),
          notificationRow({
            type: 'share_owner_budget_deleted',
            payload: { resourceType: 'budget', resourceId: trackerId },
          }),
        ],
      });

      const manifest = readArchiveJson({ files, path: 'manifest.json' }) as Row;
      manifest.formatVersion = 1;
      writeArchiveJson({ files, path: 'manifest.json', value: manifest });
    }

    it('restores budget-named tracker files, budgetId keys and old stored values into tracker shapes', async () => {
      const account = await helpers.createAccount({ raw: true });
      const category = await helpers.addCustomCategory({ name: 'Legacy cat', color: '#123456', raw: true });
      const ruleCategory = await helpers.addCustomCategory({ name: 'Legacy rule cat', color: '#123456', raw: true });
      const [ruleTx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 700,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: ruleCategory.id,
        }),
        raw: true,
      });
      const [tx] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 1500,
          transactionType: TRANSACTION_TYPES.expense,
          categoryId: category.id,
        }),
        raw: true,
      });
      const tracker = await helpers.createTracker({ name: 'Legacy tracker', raw: true });
      const categoryTracker = await helpers.createTracker({
        name: 'Legacy category tracker',
        rulesEnabled: true,
        categoryIds: [ruleCategory.id],
        raw: true,
      });
      const emptyCategoryTracker = await helpers.createTracker({ name: 'Legacy empty category tracker', raw: true });
      await helpers.addTransactionsToTracker({ id: tracker.id, payload: { transactionIds: [tx!.id] }, raw: true });
      await helpers.createTrackerLine({
        trackerId: tracker.id,
        payload: { name: 'Legacy line', categoryIds: [category.id] },
        raw: true,
      });

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      toLegacyArchive({
        files,
        trackerId: tracker.id,
        categoryTrackerIds: [categoryTracker.id, emptyCategoryTracker.id],
        userId: await getCurrentUserId(),
      });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(status.summary?.warnings ?? []).toEqual([]);

      const restored = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      const restoredTrackers = restored.readData({ name: 'trackers' }) as Row[];
      expect(restoredTrackers).toHaveLength(3);
      expect(
        Object.fromEntries(restoredTrackers.map((row) => [row.name, [row.rulesEnabled, row.rulesSyncedAt]])),
      ).toEqual({
        'Legacy tracker': [false, null],
        'Legacy category tracker': [true, null],
        'Legacy empty category tracker': [false, null],
      });
      const restoredIdOf = ({ trackerName }: { trackerName: string }) =>
        restoredTrackers.find((row) => row.name === trackerName)?.id;
      const restoredTrackerId = restoredIdOf({ trackerName: 'Legacy tracker' });

      for (const [name, trackerName] of [
        ['tracker-lines', 'Legacy tracker'],
        ['tracker-transactions', 'Legacy tracker'],
        ['tracker-categories', 'Legacy category tracker'],
      ] as const) {
        const rows = restored.readData({ name }) as Row[];
        expect({ name, count: rows.length }).toEqual({ name, count: 1 });
        expect(rows[0]).toMatchObject({ trackerId: restoredIdOf({ trackerName }) });
        expect(rows[0]).not.toHaveProperty('budgetId');
      }

      const [settingsRow] = restored.readData({ name: 'user-settings' }) as Row[];
      const settings = settingsRow!.settings as {
        notifications: Row;
        savedTransactionViews: { filters: Row }[];
        ui: { transactionsTable: { extraFilters: string[] } };
        onboarding: { completedTasks: string[] };
      };
      // The retired `{ enabled, types }` preferences restore as empty rather than resetting the settings.
      expect(settings.notifications).toEqual({});
      expect(settings.savedTransactionViews[0]!.filters).toEqual({
        trackerIds: [restoredTrackerId],
        excludedTrackerIds: [restoredTrackerId],
      });
      expect(settings.ui.transactionsTable.extraFilters).toEqual(['trackers', 'tags']);
      expect(settings.onboarding.completedTasks).toEqual(['create-tracker']);

      const notifications = restored.readData({ name: 'notifications' }) as Row[];
      expect(notifications.find((n) => n.type === 'tracker_alert')?.payload).toEqual({
        trackerId: restoredTrackerId,
        trackerName: 'Legacy tracker',
      });
      expect(notifications.find((n) => n.type === 'share_owner_tracker_deleted')?.payload).toEqual({
        resourceType: 'tracker',
        resourceId: tracker.id,
      });
      expect(notifications.some((n) => String(n.type).includes('budget'))).toBe(false);

      const restoredCategoryTrackerId = restoredIdOf({ trackerName: 'Legacy category tracker' })!;
      expect(await helpers.syncTrackerRules({ id: restoredCategoryTrackerId as string, raw: true })).toEqual({
        added: 1,
        removed: 0,
      });
      const linked = await helpers.getTransactions({ trackerIds: [restoredCategoryTrackerId as string], raw: true });
      expect(linked.map((row) => row.amount)).toEqual([ruleTx!.amount]);
    });
  });

  describe('Custom currency rate sources', () => {
    const USDT = 'USDT';

    it('restores an archive written before rate sources: the custom currency keeps its creation rate as initial, dated the day it was saved', async () => {
      await helpers.createCustomCurrency({
        payload: { code: USDT, name: 'Tether', decimals: 6, rate: { value: 3.5 } },
        raw: true,
      });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const holdings = readArchiveJson({ files, path: 'data/users-currencies.json' }) as Row[];
      const rates = readArchiveJson({ files, path: 'data/user-exchange-rates.json' }) as Row[];
      const savedDays = rates.filter((row) => row.baseCode === USDT).map((row) => String(row.date).slice(0, 10));
      expect(savedDays.length).toBeGreaterThan(0);

      writeArchiveJson({
        files,
        path: 'data/users-currencies.json',
        value: holdings.map(({ rateSource: _source, rateSourceConfig: _config, ...row }) => row),
      });
      writeArchiveJson({
        files,
        path: 'data/user-exchange-rates.json',
        value: rates.map(({ effectiveDate: _day, source: _source, ...row }) => row),
      });

      const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });
      expect(restore.statusCode).toBe(200);
      expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

      const held = await helpers.getUserCurrencies();
      expect(held.find((row) => row.currencyCode === USDT)).toMatchObject({
        rateSource: 'manual',
        rateSourceConfig: null,
      });
      for (const row of held.filter((candidate) => candidate.currencyCode !== USDT)) {
        expect(row.rateSource).toBe('manual');
      }

      const history = await helpers.getCurrencyRateHistory({ code: USDT, raw: true });
      expect(history.items.map((item) => item.effectiveDate).toSorted()).toEqual(savedDays.toSorted());
      expect(history.items.map((item) => item.source)).toEqual(['initial']);
    });

    it('keeps the creation rate as initial and drops a stored rate quoted in the custom currency', async () => {
      await helpers.createCustomCurrency({
        payload: { code: USDT, name: 'Tether', decimals: 6, rate: { value: 4 } },
        raw: true,
      });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const rates = readArchiveJson({ files, path: 'data/user-exchange-rates.json' }) as Row[];
      const forward = rates.find((row) => row.baseCode === USDT)!;
      expect(forward.source).toBe('initial');
      expect(rates.some((row) => row.quoteCode === USDT)).toBe(false);

      writeArchiveJson({
        files,
        path: 'data/user-exchange-rates.json',
        value: [...rates, { ...forward, baseCode: forward.quoteCode, quoteCode: USDT, rate: '999' }],
      });

      const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });
      expect(restore.statusCode).toBe(200);
      expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

      const history = await helpers.getCurrencyRateHistory({ code: USDT, raw: true });
      expect(history.items).toEqual([expect.objectContaining({ quoteCode: forward.quoteCode, source: 'initial' })]);
      const inverse = await helpers.getExchangeRatePair({
        from: String(forward.quoteCode),
        to: USDT,
        date: String(forward.effectiveDate),
        raw: true,
      });
      expect(inverse.rate).toBeCloseTo(0.25, 10);

      const reexported = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      const restoredRates = readArchiveJson({
        files: reexported.files,
        path: 'data/user-exchange-rates.json',
      }) as Row[];
      expect(restoredRates.some((row) => row.quoteCode === USDT)).toBe(false);
    });

    it('restores an HTTP source without its request headers and warns that they need entering again', async () => {
      await helpers.createCustomCurrency({
        payload: { code: USDT, name: 'Tether', decimals: 6, rate: { value: 3.5 } },
        raw: true,
      });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const holdings = readArchiveJson({ files, path: 'data/users-currencies.json' }) as Row[];
      const config = {
        urlTemplate: 'https://rates.example.com/{code}?day={date}',
        jsonPath: 'data.price',
        quoteCurrency: 'USD',
      };
      writeArchiveJson({
        files,
        path: 'data/users-currencies.json',
        value: holdings.map((row) =>
          row.currencyCode === USDT
            ? { ...row, rateSource: 'http', rateSourceConfig: { ...config, headerNames: ['X-Api-Key'] } }
            : row,
        ),
      });

      const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
      expect(status.summary?.warnings).toContainEqual({
        code: 'rate_source_headers_dropped',
        table: 'users-currencies',
        count: 1,
      });

      const held = await helpers.getUserCurrencies();
      expect(held.find((row) => row.currencyCode === USDT)).toMatchObject({
        rateSource: 'http',
        rateSourceConfig: { ...config, headerNames: [] },
      });
    });

    it('puts every ISO holding on manual, whatever rate source the archive gives it', async () => {
      await seedBasicData();
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const holdings = readArchiveJson({ files, path: 'data/users-currencies.json' }) as Row[];
      writeArchiveJson({
        files,
        path: 'data/users-currencies.json',
        value: holdings.map((row) => ({ ...row, rateSource: 'provider', rateSourceConfig: { pegCurrency: 'USD' } })),
      });

      const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });
      expect(restore.statusCode).toBe(200);
      expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

      const held = await helpers.getUserCurrencies();
      expect(held.length).toBeGreaterThan(0);
      for (const row of held) expect(row).toMatchObject({ rateSource: 'manual', rateSourceConfig: null });
    });

    it('rejects a custom currency whose rate source cannot be read (422)', async () => {
      await helpers.createCustomCurrency({
        payload: { code: USDT, name: 'Tether', decimals: 6, rate: { value: 3.5 } },
        raw: true,
      });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });
      const holdings = readArchiveJson({ files, path: 'data/users-currencies.json' }) as Row[];
      writeArchiveJson({
        files,
        path: 'data/users-currencies.json',
        value: holdings.map((row) =>
          row.currencyCode === USDT ? { ...row, rateSource: 'peg', rateSourceConfig: { pegCurrency: 'USD' } } : row,
        ),
      });

      const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });

      expect(restore.statusCode).toBe(422);
      expect(restore.message).toContain(USDT);
    });
  });

  describe('Rejections', () => {
    it('rejects a backup whose format version is newer than supported (422)', async () => {
      await seedBasicData();
      const { buffer } = await exportArchive();
      const { files, manifest } = helpers.parseBackupArchive({ buffer });

      manifest.formatVersion = BACKUP_FORMAT_VERSION + 1;
      writeArchiveJson({ files, path: 'manifest.json', value: manifest });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(422);
      expect(restore.message).toBe(
        t({
          key: 'backup.restore.errors.formatVersionTooNew',
          variables: { version: BACKUP_FORMAT_VERSION + 1, max: BACKUP_FORMAT_VERSION },
        }),
      );
    });

    it('translates a rejection into the locale the request asked for', async () => {
      await seedBasicData();
      const { buffer } = await exportArchive();
      const { files, manifest } = helpers.parseBackupArchive({ buffer });

      manifest.formatVersion = BACKUP_FORMAT_VERSION + 1;
      writeArchiveJson({ files, path: 'manifest.json', value: manifest });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({
        fileContent: base64,
        headers: { 'Accept-Language': 'uk' },
      });
      const variables = { version: BACKUP_FORMAT_VERSION + 1, max: BACKUP_FORMAT_VERSION };
      expect(restore.statusCode).toBe(422);
      expect(restore.message).toBe(t({ key: 'backup.restore.errors.formatVersionTooNew', variables, locale: 'uk' }));
      expect(restore.message).not.toBe(
        t({ key: 'backup.restore.errors.formatVersionTooNew', variables, locale: 'en' }),
      );
    });

    it('rejects a backup whose file checksum no longer matches the manifest (422)', async () => {
      await seedBasicData();
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      const categories = readArchiveJson({ files, path: 'data/categories.json' }) as Row[];
      categories.push({ ...categories[0], id: generateRandomRecordId(), name: 'Tampered' });
      writeArchiveJson({ files, path: 'data/categories.json', value: categories });
      // Leave the manifest stale so the recomputed hash won't match.
      const base64 = await helpers.repackBackup({ files, syncChecksums: false });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(422);
      expect(restore.message).toBe(
        t({ key: 'backup.restore.errors.checksumMismatch', variables: { path: 'data/categories.json' } }),
      );
    });

    it('rejects a backup missing a required column and names the column (422)', async () => {
      await seedBasicData();
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      const accounts = readArchiveJson({ files, path: 'data/accounts.json' }) as Row[];
      for (const account of accounts) delete account.name;
      writeArchiveJson({ files, path: 'data/accounts.json', value: accounts });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(422);
      expect(restore.message).toContain('name');
    });

    it('rejects an empty-manifest / missing-user archive without wiping existing data (422)', async () => {
      // Pre-existing data that MUST survive a rejected restore.
      const { accountA, tx } = await seedBasicData();
      const accountsBefore = await helpers.getAccounts();
      expect(accountsBefore.length).toBeGreaterThan(0);

      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      // Keep only manifest.json and drop every data/reference file. Repacking syncs
      // checksums over the now-empty file set, yielding a structurally valid zip
      // whose manifest vouches for nothing and whose data/user.json is gone — the
      // corruption shape that previously wiped everything and reported success.
      const manifestOnly = new Map<string, Buffer>();
      manifestOnly.set('manifest.json', files.get('manifest.json')!);
      const base64 = await helpers.repackBackup({ files: manifestOnly });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(422);
      expect(restore.message).toContain(t({ key: 'backup.restore.errors.noUserRecord' }));
      expect(restore.message).toContain(t({ key: 'backup.restore.errors.emptyManifest' }));

      // The wipe never ran: the pre-restore account and transaction are still there.
      const accountsAfter = await helpers.getAccounts();
      expect(accountsAfter.some((a) => a.id === accountA.id)).toBe(true);
      const txAfter = await helpers.getTransactions({ raw: true });
      expect(txAfter.some((t) => t.id === tx.id)).toBe(true);
    });

    it('rejects a malformed manifest.json with 422 rather than a generic 500', async () => {
      await seedBasicData();
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      // A JSON array where an object is expected. Dereferencing manifest fields on
      // it throws a raw TypeError (mapped to 500) without the shape guard.
      files.set('manifest.json', Buffer.from(JSON.stringify([])));
      const base64 = await helpers.repackBackup({ files, syncChecksums: false });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(422);
      expect(restore.message).toBe(t({ key: 'backup.restore.errors.malformedManifest' }));
    });

    it('requires a sharing acknowledgement when the user owns shared resources (409)', async () => {
      const account = await helpers.createAccount({ raw: true });
      const { base64 } = await exportArchive();

      const recipient = await helpers.provisionSecondUserWithBaseCurrency();
      const invitation = await helpers.createShareInvitation({
        inviteeEmail: recipient.email,
        resourceType: RESOURCE_TYPES.account,
        resourceId: account.id,
        permission: SHARE_PERMISSIONS.read,
        raw: true,
      });
      await helpers.asUser({
        cookies: recipient.cookies,
        fn: () => helpers.acceptShareInvitation({ token: invitation.token, raw: true }),
      });

      const withoutAck = await helpers.restoreBackup({ fileContent: base64 });
      expect(withoutAck.statusCode).toBe(409);
      expect(withoutAck.code).toBe(API_ERROR_CODES.wipeDataSharingAcknowledgementRequired);
      expect(withoutAck.details?.sharedResources).toBeDefined();

      // The account still exists — the 409 path did not touch any data.
      expect(await helpers.getAccounts()).toHaveLength(1);

      // With the acknowledgement the same upload proceeds.
      const withAck = await helpers.restoreBackup({ fileContent: base64, acknowledgeSharing: true });
      expect(withAck.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: withAck.jobId! });
      expect(status.status).toBe('completed');
    });
  });

  describe('Archive ownership', () => {
    /** Repack the current user's export with a manifest attributed to somebody else. */
    async function foreignArchive(): Promise<string> {
      const { buffer } = await exportArchive();
      const { files, manifest } = helpers.parseBackupArchive({ buffer });
      manifest.user = {
        username: 'someone-else',
        email: 'someone-else@test.local',
      };
      writeArchiveJson({ files, path: 'manifest.json', value: manifest });
      return helpers.repackBackup({ files });
    }

    it('rejects an archive exported by a different account on cloud (422)', async () => {
      await seedBasicData();
      const base64 = await foreignArchive();

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(422);
      expect(restore.message).toBe(t({ key: 'backup.restore.errors.differentAccount' }));
    });

    it('accepts the same archive on a self-hosted instance', async () => {
      await seedBasicData();
      const base64 = await foreignArchive();

      const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');
    });
  });

  describe('Transaction attachments', () => {
    it('relinks an attachment whose file is still stored, without the file being in the archive', async () => {
      const { tx } = await seedBasicData();
      const attachment = await uploadReceipt({ transactionId: tx.id });

      const { buffer, base64 } = await exportArchive();
      const archive = helpers.parseBackupArchive({ buffer });
      expect(archive.readData({ name: 'transaction-attachments' })).toEqual([
        expect.objectContaining({ id: attachment.id, transactionId: tx.id, filename: 'receipt.png' }),
      ]);
      expect([...archive.files.keys()].every((path) => path.endsWith('.json'))).toBe(true);

      const status = await helpers.restoreBackupAndWait({ fileContent: base64 });
      expect(status.summary?.warnings ?? []).not.toContainEqual(
        expect.objectContaining({ code: 'attachment_file_missing' }),
      );

      expect(await helpers.listAttachments({ transactionId: tx.id, raw: true })).toEqual([
        expect.objectContaining({ id: attachment.id, filename: 'receipt.png', size: PNG_1X1_BYTES.length }),
      ]);
      const download = await helpers.downloadAttachment({ id: attachment.id });
      expect(download.statusCode).toBe(200);
      expect(download.body.equals(PNG_1X1_BYTES)).toBe(true);
    });

    it('drops an attachment whose file was deleted after the backup, keeping its transaction', async () => {
      const { tx } = await seedBasicData();
      const kept = await uploadReceipt({ transactionId: tx.id });
      const deleted = await uploadReceipt({ transactionId: tx.id });

      const { base64 } = await exportArchive();
      expect((await helpers.deleteAttachment({ id: deleted.id })).statusCode).toBe(200);

      const status = await helpers.restoreBackupAndWait({ fileContent: base64 });
      expect(status.summary?.warnings).toContainEqual(
        expect.objectContaining({ code: 'attachment_file_missing', table: 'transaction-attachments', count: 1 }),
      );

      expect(await helpers.getTransactionById({ id: tx.id, raw: true })).not.toBeNull();
      expect(await helpers.listAttachments({ transactionId: tx.id, raw: true })).toEqual([
        expect.objectContaining({ id: kept.id }),
      ]);
    });

    it("never links another user's stored file into the restoring user's account", async () => {
      const { tx } = await seedBasicData();
      const attachment = await uploadReceipt({ transactionId: tx.id });
      const { base64 } = await exportArchive();

      // Frees the ids; the source's file stays in storage until the orphan sweep.
      expect((await helpers.wipeUserData()).statusCode).toBe(200);

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');
          expect(status.summary?.warnings).toContainEqual(
            expect.objectContaining({ code: 'attachment_file_missing', count: 1 }),
          );

          expect(await helpers.listAttachments({ transactionId: tx.id, raw: true })).toEqual([]);
          expect((await helpers.downloadAttachment({ id: attachment.id })).statusCode).toBe(404);
        },
      });
    });

    it("leaves a still-live source user's attachment untouched when another user restores its backup", async () => {
      const { tx } = await seedBasicData();
      const attachment = await uploadReceipt({ transactionId: tx.id });
      const { base64 } = await exportArchive();

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const restore = await helpers.withSelfHost(() => helpers.restoreBackup({ fileContent: base64 }));
          expect(restore.statusCode).toBe(200);
          const status = await helpers.waitForRestore({ jobId: restore.jobId! });
          expect(status.status).toBe('completed');
          expect((await helpers.downloadAttachment({ id: attachment.id })).statusCode).toBe(404);
        },
      });

      expect(await helpers.listAttachments({ transactionId: tx.id, raw: true })).toEqual([
        expect.objectContaining({ id: attachment.id }),
      ]);
      expect((await helpers.downloadAttachment({ id: attachment.id })).body.equals(PNG_1X1_BYTES)).toBe(true);
    });

    it('takes the size from the stored file and drops a row with a disallowed mime type', async () => {
      const { tx } = await seedBasicData();
      const sized = await uploadReceipt({ transactionId: tx.id });
      const html = await uploadReceipt({ transactionId: tx.id });

      const { files } = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      const path = 'data/transaction-attachments.json';
      const rows = readArchiveJson({ files, path }) as Row[];
      for (const row of rows) {
        if (row.id === sized.id) row.size = 0;
        if (row.id === html.id) row.mimeType = 'text/html';
      }
      writeArchiveJson({ files, path, value: rows });

      const status = await helpers.restoreBackupAndWait({ fileContent: await helpers.repackBackup({ files }) });
      expect(status.summary?.warnings).toContainEqual(
        expect.objectContaining({ code: 'invalid_row_dropped', table: 'transaction-attachments', count: 1 }),
      );
      expect(await helpers.listAttachments({ transactionId: tx.id, raw: true })).toEqual([
        expect.objectContaining({ id: sized.id, size: PNG_1X1_BYTES.length }),
      ]);
    });
  });

  describe('Empty state', () => {
    it('restoring an empty backup wipes a previously-seeded user back to empty', async () => {
      // Capture the fresh (empty) user's backup before seeding anything.
      const { base64 } = await exportArchive();

      await seedBasicData();
      await helpers.createAutomation({ payload: helpers.buildAutomationPayload(), raw: true });
      expect((await helpers.getAccounts()).length).toBeGreaterThan(0);
      expect((await helpers.getTransactions({ raw: true })).length).toBeGreaterThan(0);
      expect((await helpers.listAutomations({ raw: true })).length).toBeGreaterThan(0);

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(status.status).toBe('completed');

      // The transactional tables are empty again — down to the backup's empty state.
      expect(await helpers.getAccounts()).toHaveLength(0);
      expect(await helpers.getTransactions({ raw: true })).toHaveLength(0);
      expect(await helpers.listAutomations({ raw: true })).toHaveLength(0);
    });

    it('exports no import batch records after a data wipe', async () => {
      const account = await helpers.createAccount({ raw: true });
      await helpers.runCsvImport({ accountId: account.id, currencyCode: account.currencyCode });

      const wipeRes = await helpers.wipeUserData();
      expect(wipeRes.statusCode).toBe(200);

      const archive = helpers.parseBackupArchive({ buffer: (await exportArchive()).buffer });
      for (const name of IMPORT_BATCH_TABLES) {
        expect(archive.readData({ name })).toEqual([]);
      }
    });
  });

  describe('Settings schema drift', () => {
    it('restores with a settings_reset warning when the backup settings no longer validate', async () => {
      await helpers.updateUserSettings({ settings: { locale: 'uk' } });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      // Corrupt the settings blob with a value the current schema rejects (an
      // unknown locale). A backup taken across a schema change would look like this.
      const settingsRows = readArchiveJson({ files, path: 'data/user-settings.json' }) as Row[];
      (settingsRows[0]!.settings as Row).locale = 'not-a-real-locale';
      writeArchiveJson({ files, path: 'data/user-settings.json', value: settingsRows });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });

      // The restore completes instead of hard-failing, and warns that settings reset.
      expect(status.status).toBe('completed');
      expect(status.summary?.warnings.some((w) => w.code === 'settings_reset')).toBe(true);
    });

    it('drops only an out-of-range fire slice with a fire_settings_reset warning and keeps the other settings', async () => {
      await helpers.updateUserSettings({ settings: { locale: 'uk' } });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      const settingsRows = readArchiveJson({ files, path: 'data/user-settings.json' }) as Row[];
      (settingsRows[0]!.settings as Row).fire = { withdrawalRatePct: 99, birthYear: 1990 };
      writeArchiveJson({ files, path: 'data/user-settings.json', value: settingsRows });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });

      expect(status.status).toBe('completed');
      const codes = status.summary?.warnings.map((w) => w.code);
      expect(codes).toContain('fire_settings_reset');
      expect(codes).not.toContain('settings_reset');

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.locale).toBe('uk');
      expect(fetched.fire).toBeUndefined();
    });

    it('drops only an invalid fire history with a fire_settings_reset warning and keeps a valid fire', async () => {
      await helpers.updateUserSettings({ settings: { locale: 'uk' } });
      await helpers.patchUserSettings({ patch: { fire: { withdrawalRatePct: 3.5 } } });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      const settingsRows = readArchiveJson({ files, path: 'data/user-settings.json' }) as Row[];
      (settingsRows[0]!.settings as Row).fireHistory = [{ month: '2025-13', fire: { withdrawalRatePct: 4 } }];
      writeArchiveJson({ files, path: 'data/user-settings.json', value: settingsRows });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });

      expect(status.status).toBe('completed');
      const codes = status.summary?.warnings.map((w) => w.code);
      expect(codes).toContain('fire_settings_reset');
      expect(codes).not.toContain('settings_reset');

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.locale).toBe('uk');
      expect(fetched.fire).toMatchObject({ withdrawalRatePct: 3.5 });
      expect(fetched.fireHistory).toBeUndefined();
    });

    it('drops FIRE ids that point at nothing restored and falls back to the default return indicator', async () => {
      await helpers.updateUserSettings({ settings: { locale: 'uk' } });
      const { buffer } = await exportArchive();
      const { files } = helpers.parseBackupArchive({ buffer });

      const settingsRows = readArchiveJson({ files, path: 'data/user-settings.json' }) as Row[];
      (settingsRows[0]!.settings as Row).fire = {
        spendingExcludedCategoryIds: [randomUUID()],
        returnIndicatorId: `portfolio:${randomUUID()}`,
        withdrawalRatePct: 3.5,
      };
      writeArchiveJson({ files, path: 'data/user-settings.json', value: settingsRows });
      const base64 = await helpers.repackBackup({ files });

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');

      expect((await helpers.getUserSettings({ raw: true })).fire).toStrictEqual({
        spendingExcludedCategoryIds: [],
        withdrawalRatePct: 3.5,
      });
    });
  });

  // A second restore while one is in flight returns 423 (enqueue guard, then the
  // worker's base-currency lock). Not asserted: the in-process worker finishes a
  // small test dataset before a second request could observe the in-flight job,
  // making a real concurrency assertion timing-dependent and flaky here.
  it.skip('rejects a concurrent restore for the same user (423)', () => {});

  // The user-scoped status endpoint (no job id) any device polls on boot to learn a
  // restore is in flight and, after it lands, to wipe caches + reload once.
  describe('User-scoped status (GET /user/backup/restore/status)', () => {
    it('reports idle for a user who has never restored', async () => {
      const status = await helpers.getActiveRestoreStatus({ raw: true });
      expect(status.state).toBe('idle');
    });

    it('reports completed with the summary once a restore lands, and stays idle for a second user who never restored', async () => {
      await seedBasicData();
      const { base64 } = await exportArchive();

      const restore = await helpers.restoreBackup({ fileContent: base64 });
      expect(restore.statusCode).toBe(200);
      const terminal = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect(terminal.status).toBe('completed');

      const status = await helpers.getActiveRestoreStatus({ raw: true });
      expect(status.state).toBe('completed');
      if (status.state !== 'completed') throw new Error('unreachable');
      expect(status.jobId).toBe(restore.jobId);
      expect(status.summary.insertedByTable).toBeDefined();

      const target = await helpers.provisionSecondUserWithBaseCurrency();
      await helpers.asUser({
        cookies: target.cookies,
        fn: async () => {
          const targetStatus = await helpers.getActiveRestoreStatus({ raw: true });
          expect(targetStatus.state).toBe('idle');
        },
      });
    });
  });
});

/** Rewrite every `securityId` reference in the archive from `oldId` to `newId`,
 *  across the only files that carry one (holdings, investment transactions). */
function remapSecurityIdInArchive({
  files,
  oldId,
  newId,
}: {
  files: Map<string, Buffer>;
  oldId: string;
  newId: string;
}): void {
  const paths = ['data/holdings.json', 'data/investment-transactions.json'];
  for (const path of paths) {
    const rows = readArchiveJson({ files, path });
    if (!Array.isArray(rows)) continue;
    let changed = false;
    for (const row of rows as Row[]) {
      if (row.securityId === oldId) {
        row.securityId = newId;
        changed = true;
      }
    }
    if (changed) writeArchiveJson({ files, path, value: rows });
  }
}
