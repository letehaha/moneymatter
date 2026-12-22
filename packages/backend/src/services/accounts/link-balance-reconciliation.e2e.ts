import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  type AccountApiResponse,
  API_ERROR_CODES,
  BANK_PROVIDER_TYPE,
  type ExternalMonobankTransactionResponse,
  type LinkResidualTarget,
  type RecordId,
  SUBSCRIPTION_FREQUENCIES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  VEHICLE_CLASS,
  asCents,
  asDecimal,
} from '@bt/shared/types';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import Accounts from '@models/accounts.model';
import Balances from '@models/balances.model';
import Transactions from '@models/transactions.model';
import { redisClient } from '@root/redis-client';
import { REDIS_KEYS, SyncStatus } from '@services/bank-data-providers/sync/sync-status-tracker';
import * as helpers from '@tests/helpers';
import { getMockedLunchFlowTransactions } from '@tests/mocks/lunchflow/data';
import {
  LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
  VALID_LUNCHFLOW_API_KEY,
  getLunchFlowBalanceMock,
  getLunchFlowTransactionsMock,
} from '@tests/mocks/lunchflow/mock-api';
import { MONOBANK_URLS_MOCK, getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import { getMockedWalutomatHistory } from '@tests/mocks/walutomat/data';
import { getWalutomatBalancesMock, getWalutomatHistoryMock } from '@tests/mocks/walutomat/mock-api';
import { addHours, format, startOfDay, subDays, subMinutes, subYears } from 'date-fns';
import { HttpResponse, http } from 'msw';
import { Op } from 'sequelize';

/**
 * Linking force-writes the bank balance and, by default, moves the unexplained
 * residual into the opening balance without minting a "Balance adjustment" row.
 * With `residualTarget: 'adjustment'` one such row dated at the link carries the
 * residual instead and the opening balance stays put. Regular syncs never
 * import pre-link statement rows over manual history, whose bank copies dedup
 * cannot recognize; a manual period load may, merging them into manual rows.
 * Only an account with no rows backfills.
 * Invariant checked throughout: initialBalance + Σsigned(tx) === currentBalance.
 */

const extractError = (response: unknown) =>
  (response as helpers.CustomResponse<unknown>).body.response as unknown as { code: string; message: string };

/** Bank-reported balance of LunchFlow account 1001, in dollars unless `currency` says otherwise. */
const mockBankBalance = ({ amount, currency = 'USD' }: { amount: number; currency?: string }) =>
  getLunchFlowBalanceMock({
    accountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
    response: { balance: { amount: asDecimal(amount), currency } },
  });

// The list reads raw rows, so `amount` is the DECIMAL column's exact string.
const sumSignedCents = (transactions: Transactions[]) =>
  transactions.reduce((acc, tx) => {
    const cents = Money.fromDecimal(tx.amount as unknown as string).toCents();
    return acc + (tx.transactionType === 'income' ? cents : -cents);
  }, 0);

const filterBalanceAdjustments = (transactions: Transactions[]) =>
  transactions.filter((tx) => (tx.externalData as { balanceAdjustment?: boolean } | null)?.balanceAdjustment === true);

const readReconciliation = (account: Accounts) => account.externalData!.bankConnection!.balanceReconciliation;

const readPreTodayBalanceRows = async ({ accountId }: { accountId: string }) => {
  const rows = await Balances.findAll({
    where: { accountId, date: { [Op.lt]: format(new Date(), 'yyyy-MM-dd') } },
    order: [['date', 'ASC']],
  });
  return rows.map((row) => ({ date: new Date(row.date).toISOString(), amountCents: row.amount.toCents() }));
};

/** Seeds a manual expense 10 days back so the account has Balances history before the link day. */
const seedManualHistory = async ({ accountId, amount }: { accountId: RecordId; amount: number }) => {
  await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId,
      amount,
      transactionType: TRANSACTION_TYPES.expense,
      time: subDays(new Date(), 10).toISOString(),
    }),
    raw: true,
  });
  return readPreTodayBalanceRows({ accountId });
};

const setupLinkedScenario = async ({
  currencyCode = 'USD',
  initialBalance,
  bankBalance,
  bankTransactions,
  beforeLink,
  residualTarget,
}: {
  currencyCode?: string;
  initialBalance: number;
  bankBalance: number;
  bankTransactions: ReturnType<typeof getMockedLunchFlowTransactions>;
  residualTarget?: LinkResidualTarget;
  /** Seeds account state (e.g. manual transactions) between creation and linking. */
  beforeLink?: ({ accountId }: { accountId: Accounts['id'] }) => Promise<void>;
}) => {
  const account = await helpers.createAccountIn({ currencyCode, name: 'Linkable system account', initialBalance });

  if (beforeLink) await beforeLink({ accountId: account.id });

  const { connectionId } = await helpers.bankDataProviders.connectProvider({
    providerType: BANK_PROVIDER_TYPE.LUNCHFLOW,
    credentials: { apiKey: VALID_LUNCHFLOW_API_KEY },
    raw: true,
  });

  global.mswMockServer.use(
    getLunchFlowTransactionsMock({ response: bankTransactions, accountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID }),
    mockBankBalance({ amount: bankBalance, currency: currencyCode }),
  );

  const preLinkAccount = (await Accounts.findByPk(account.id))!;

  const linkResponse = await helpers.linkAccountToBankConnection({
    id: account.id,
    connectionId,
    externalAccountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
    residualTarget,
    raw: false,
  });
  expect(linkResponse.statusCode).toBe(200);

  return {
    account,
    preLinkAccount,
    connectionId,
    balanceDifference: helpers.extractResponse(linkResponse).balanceDifference,
  };
};

/** Rejects with a clear message instead of hanging until the Jest timeout. */
const within = <T>({ promise, ms, what }: { promise: Promise<T>; ms: number; what: string }) =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what} within ${ms}ms`)), ms)),
  ]);

/** Serves `rows` from the statement endpoint, holding each request until `release` is called. */
const holdStatement = ({ rows }: { rows: ExternalMonobankTransactionResponse[] }) => {
  let markRequested!: () => void;
  const requested = new Promise<void>((resolve) => {
    markRequested = resolve;
  });
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const counter = { requests: 0 };
  const handler = http.get(MONOBANK_URLS_MOCK.personalStatement, async () => {
    counter.requests += 1;
    markRequested();
    await released;
    return HttpResponse.json(rows);
  });
  return { handler, requested, release, counter };
};

const readTodayBalanceRow = async ({ accountId }: { accountId: string }) =>
  Balances.findOne({ where: { accountId, date: format(new Date(), 'yyyy-MM-dd') } });

describe('Balance reconciliation when linking account to a bank connection', () => {
  it('does not create an adjustment transaction when the gap is fully explained by synced transactions', async () => {
    // Bank: 1000 (matches system balance) + 100 income from the gap = 1100.
    const bankTransactions = getMockedLunchFlowTransactions(1);
    bankTransactions.transactions[0]!.amount = asDecimal(100);
    bankTransactions.transactions[0]!.date = subDays(new Date(), 1).toISOString();

    const { account } = await setupLinkedScenario({
      initialBalance: 1000,
      bankBalance: 1100,
      bankTransactions,
    });

    const updatedAccount = (await Accounts.findByPk(account.id))!;
    const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

    // The gap income must be synced exactly once.
    const syncedIncomes = transactions.filter((tx) => tx.originalId !== null);
    expect(syncedIncomes.length).toBe(1);

    const adjustments = transactions.filter(
      (tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
    );
    expect(adjustments.length).toBe(0);

    expect(updatedAccount.currentBalance.toNumber()).toBe(1100);
    expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
      updatedAccount.currentBalance.toCents(),
    );
  });

  it('absorbs a residual difference into initialBalance when the bank returns no transactions', async () => {
    const { account, preLinkAccount, balanceDifference } = await setupLinkedScenario({
      initialBalance: 1000,
      bankBalance: 1100,
      bankTransactions: { transactions: [], total: 0 },
    });
    expect(balanceDifference).toBe(100);

    const updatedAccount = (await Accounts.findByPk(account.id))!;
    const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

    const adjustments = transactions.filter(
      (tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
    );
    expect(adjustments.length).toBe(0);

    expect(readReconciliation(updatedAccount)).toMatchObject({
      residualTarget: 'opening-balance',
      systemBalance: 1000,
      externalBalance: 1100,
      difference: 100,
      absorbedResidual: 100,
    });
    expect(updatedAccount.currentBalance.toNumber()).toBe(1100);
    // The unexplainable +100 must land in initialBalance, not in a visible row.
    expect(updatedAccount.initialBalance.toNumber()).toBe(1100);
    expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
      updatedAccount.currentBalance.toCents(),
    );

    // The USD opening balance moved, so its base-currency stamp must be re-derived
    // rather than left on the pre-link value.
    expect(updatedAccount.refInitialBalance).not.toBeNull();
    expect(updatedAccount.refInitialBalance.toCents()).not.toBe(preLinkAccount.refInitialBalance.toCents());
    expect(updatedAccount.refInitialBalance.toCents()).toBeGreaterThan(preLinkAccount.refInitialBalance.toCents());

    // The restamp cascade shifts every Balances row, including today's, which
    // the sync pinned to the bank's authoritative balance. It must stay pinned.
    const todayRow = await readTodayBalanceRow({ accountId: account.id });
    expect(todayRow).not.toBeNull();
    expect(todayRow!.amount.toCents()).toBe(updatedAccount.refCurrentBalance.toCents());
  });

  it('rounds the bank balance to the account currency decimals before reconciling', async () => {
    const { account, balanceDifference } = await setupLinkedScenario({
      currencyCode: 'JPY',
      initialBalance: 1000,
      bankBalance: 1500.6,
      bankTransactions: { transactions: [], total: 0 },
    });
    expect(balanceDifference).toBe(501);

    expect(readReconciliation((await Accounts.findByPk(account.id))!)).toMatchObject({
      systemBalance: 1000,
      externalBalance: 1501,
      difference: 501,
      absorbedResidual: 501,
    });
  });

  it('absorbs the whole pre-link gap without importing pre-link bank history over manual rows', async () => {
    // Manual history: 1000 opening − 200 expense + 50 income = 850 tracked.
    // The bank reports 1200 plus a +100 row from yesterday. Forward-only
    // linking must not import that pre-link row (the manual ledger owns
    // pre-link history, whose bank copies dedup cannot recognize), so the
    // full 350 gap moves to the opening balance.
    let manualRowsBefore: Transactions[] = [];

    const bankTransactions = getMockedLunchFlowTransactions(1);
    bankTransactions.transactions[0]!.amount = asDecimal(100);
    bankTransactions.transactions[0]!.date = subDays(new Date(), 1).toISOString();

    const { account } = await setupLinkedScenario({
      initialBalance: 1000,
      bankBalance: 1200,
      bankTransactions,
      beforeLink: async ({ accountId }) => {
        await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId,
            amount: 200,
            transactionType: TRANSACTION_TYPES.expense,
            time: subDays(new Date(), 10).toISOString(),
          }),
          raw: true,
        });
        await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId,
            amount: 50,
            transactionType: TRANSACTION_TYPES.income,
            time: subDays(new Date(), 5).toISOString(),
          }),
          raw: true,
        });
        manualRowsBefore = await Transactions.findAll({ where: { accountId }, raw: true });
      },
    });

    const updatedAccount = (await Accounts.findByPk(account.id))!;
    const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

    const syncedRows = transactions.filter((tx) => tx.originalId !== null);
    expect(syncedRows.length).toBe(0);

    // The manual rows must survive the link untouched.
    const manualRowsAfter = transactions.filter((tx) => tx.originalId === null);
    expect(manualRowsAfter.length).toBe(2);
    expect(manualRowsBefore.length).toBe(2);
    for (const before of manualRowsBefore) {
      const after = manualRowsAfter.find((tx) => tx.id === before.id);
      expect(after).toBeDefined();
      expect(after!.time).toEqual(before.time);
      expect(Number(after!.amount)).toBe(Number(before.amount));
      expect(after!.transactionType).toBe(before.transactionType);
      expect(after!.transferNature).toBe(before.transferNature);
    }

    expect(updatedAccount.currentBalance.toNumber()).toBe(1200);
    expect(updatedAccount.initialBalance.toNumber()).toBe(1350);
    expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
      updatedAccount.currentBalance.toCents(),
    );
  });

  it('does not duplicate a manually-logged purchase whose bank timestamp falls inside the pre-link window', async () => {
    // The user logged the purchase at T; the bank stamped its copy at T+30m
    // (backdated entry or settlement delay). Forward-only linking must not
    // re-import the bank's copy: the pre-link gap belongs to the opening
    // balance, not to a duplicated row.
    const manualTime = subMinutes(new Date(), 180);
    const bankTime = subMinutes(new Date(), 150);

    const bankTransactions = getMockedLunchFlowTransactions(1);
    bankTransactions.transactions[0]!.amount = asDecimal(-30);
    bankTransactions.transactions[0]!.date = bankTime.toISOString();

    const { account } = await setupLinkedScenario({
      initialBalance: 1000,
      bankBalance: 1200,
      bankTransactions,
      beforeLink: async ({ accountId }) => {
        await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId,
            amount: 30,
            transactionType: TRANSACTION_TYPES.expense,
            time: manualTime.toISOString(),
          }),
          raw: true,
        });
      },
    });

    const updatedAccount = (await Accounts.findByPk(account.id))!;
    const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

    // Only the manual row must exist: the bank's copy of the same purchase
    // must not have been imported as a second row.
    expect(transactions.length).toBe(1);
    expect(transactions.filter((tx) => tx.originalId !== null).length).toBe(0);

    expect(updatedAccount.currentBalance.toNumber()).toBe(1200);
    // Tracked state was 1000 − 30 = 970, bank says 1200: the whole 230 gap is
    // opening-balance history the provider never handed us.
    expect(updatedAccount.initialBalance.toNumber()).toBe(1230);
    expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
      updatedAccount.currentBalance.toCents(),
    );
  });

  it('keeps the ledger intact across an unlink → relink cycle with unchanged bank state', async () => {
    const bankTransactions = getMockedLunchFlowTransactions(1);
    bankTransactions.transactions[0]!.amount = asDecimal(100);
    bankTransactions.transactions[0]!.date = subDays(new Date(), 1).toISOString();

    const { account } = await setupLinkedScenario({
      initialBalance: 1000,
      bankBalance: 1100,
      bankTransactions,
    });

    await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });

    const { connections } = await helpers.bankDataProviders.listUserConnections({ raw: true });
    global.mswMockServer.use(
      getLunchFlowTransactionsMock({ response: bankTransactions, accountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID }),
      mockBankBalance({ amount: 1100 }),
    );

    const relinkResponse = await helpers.linkAccountToBankConnection({
      id: account.id,
      connectionId: connections[0]!.id,
      externalAccountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
      raw: false,
    });
    expect(relinkResponse.statusCode).toBe(200);

    const updatedAccount = (await Accounts.findByPk(account.id))!;
    const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

    const adjustments = transactions.filter(
      (tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
    );
    expect(adjustments.length).toBe(0);

    // The gap income must not be duplicated by the relink sync.
    const nonAdjustment = transactions.filter(
      (tx) => tx.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
    );
    expect(nonAdjustment.length).toBe(1);

    expect(updatedAccount.currentBalance.toNumber()).toBe(1100);
    expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
      updatedAccount.currentBalance.toCents(),
    );
  });

  it('turns off auto-record on subscriptions booked to the linked account', async () => {
    let subscriptionId = '';
    await setupLinkedScenario({
      initialBalance: 1000,
      bankBalance: 1000,
      bankTransactions: { transactions: [], total: 0 },
      beforeLink: async ({ accountId }) => {
        const today = format(new Date(), 'yyyy-MM-dd');
        const subscription = await helpers.createSubscription({
          name: 'Auto-recorded',
          frequency: SUBSCRIPTION_FREQUENCIES.monthly,
          startDate: today,
          dueDate: today,
          accountId,
          expectedAmount: 10,
          expectedCurrencyCode: 'USD',
          autoRecord: true,
          raw: true,
        });
        expect(subscription.autoRecord).toBe(true);
        subscriptionId = subscription.id;
      },
    });

    const subscription = await helpers.getSubscriptionById({ id: subscriptionId, raw: true });
    expect(subscription.autoRecord).toBe(false);
  });

  describe("residualTarget: 'adjustment'", () => {
    it('records the residual as one adjustment row at the link time and leaves the opening balance alone', async () => {
      // Tracked 1000 − 50 = 950, bank says 900: a −50 residual the sync cannot explain.
      let preLinkBalanceRows: Awaited<ReturnType<typeof readPreTodayBalanceRows>> = [];

      const { account } = await setupLinkedScenario({
        initialBalance: 1000,
        bankBalance: 900,
        bankTransactions: { transactions: [], total: 0 },
        residualTarget: 'adjustment',
        beforeLink: async ({ accountId }) => {
          preLinkBalanceRows = await seedManualHistory({ accountId, amount: 50 });
        },
      });

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });
      const reconciliation = readReconciliation(updatedAccount);

      const adjustments = filterBalanceAdjustments(transactions);
      expect(adjustments.length).toBe(1);
      const adjustment = adjustments[0]!;
      expect(adjustment.transactionType).toBe(TRANSACTION_TYPES.expense);
      expect(Number(adjustment.amount)).toBe(50);
      expect(adjustment.transferNature).toBe(TRANSACTION_TRANSFER_NATURE.transfer_out_wallet);
      expect(new Date(adjustment.time).toISOString()).toBe(updatedAccount.externalData!.bankConnection!.linkedAt);

      expect(reconciliation.residualTarget).toBe('adjustment');
      expect(reconciliation.adjustmentTransactionId).toBe(adjustment.id);
      expect(reconciliation).not.toHaveProperty('absorbedResidual');

      expect(updatedAccount.initialBalance.toNumber()).toBe(1000);
      expect(updatedAccount.currentBalance.toNumber()).toBe(900);
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );

      expect(preLinkBalanceRows.length).toBeGreaterThan(0);
      expect(await readPreTodayBalanceRows({ accountId: account.id })).toEqual(
        expect.arrayContaining(preLinkBalanceRows),
      );

      const todayRow = await readTodayBalanceRow({ accountId: account.id });
      expect(todayRow!.amount.toCents()).toBe(updatedAccount.refCurrentBalance.toCents());
    });

    it('creates no adjustment row when the synced transactions explain the whole gap', async () => {
      const bankTransactions = getMockedLunchFlowTransactions(1);
      bankTransactions.transactions[0]!.amount = asDecimal(100);
      bankTransactions.transactions[0]!.date = subDays(new Date(), 1).toISOString();

      const { account } = await setupLinkedScenario({
        initialBalance: 1000,
        bankBalance: 1100,
        bankTransactions,
        residualTarget: 'adjustment',
      });

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });
      const reconciliation = readReconciliation(updatedAccount);

      expect(transactions.filter((tx) => tx.originalId !== null).length).toBe(1);
      expect(filterBalanceAdjustments(transactions).length).toBe(0);
      expect(reconciliation.residualTarget).toBe('adjustment');
      expect(reconciliation.adjustmentTransactionId).toBeNull();

      expect(updatedAccount.initialBalance.toNumber()).toBe(1000);
      expect(updatedAccount.currentBalance.toNumber()).toBe(1100);
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );
    });

    it('keeps exactly one adjustment row across an unlink → relink cycle with unchanged bank state', async () => {
      const { account } = await setupLinkedScenario({
        initialBalance: 1000,
        bankBalance: 1100,
        bankTransactions: { transactions: [], total: 0 },
        residualTarget: 'adjustment',
      });

      await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });

      const { connections } = await helpers.bankDataProviders.listUserConnections({ raw: true });
      global.mswMockServer.use(
        getLunchFlowTransactionsMock({
          response: { transactions: [], total: 0 },
          accountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
        }),
        mockBankBalance({ amount: 1100 }),
      );

      const relinkResponse = await helpers.linkAccountToBankConnection({
        id: account.id,
        connectionId: connections[0]!.id,
        externalAccountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
        residualTarget: 'adjustment',
        raw: false,
      });
      expect(relinkResponse.statusCode).toBe(200);

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

      const adjustments = filterBalanceAdjustments(transactions);
      expect(adjustments.length).toBe(1);
      expect(adjustments[0]!.transactionType).toBe(TRANSACTION_TYPES.income);
      expect(Number(adjustments[0]!.amount)).toBe(100);
      expect(readReconciliation(updatedAccount).adjustmentTransactionId).toBeNull();

      expect(updatedAccount.initialBalance.toNumber()).toBe(1000);
      expect(updatedAccount.currentBalance.toNumber()).toBe(1100);
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );
    });

    it('rejects an unknown residualTarget and leaves the account unlinked', async () => {
      await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ currencyCode: 'USD', initialBalance: 1000 }),
        raw: true,
      });
      const { connectionId } = await helpers.bankDataProviders.connectProvider({
        providerType: BANK_PROVIDER_TYPE.LUNCHFLOW,
        credentials: { apiKey: VALID_LUNCHFLOW_API_KEY },
        raw: true,
      });

      const response = await helpers.linkAccountToBankConnection({
        id: account.id,
        connectionId,
        externalAccountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
        residualTarget: 'foo' as LinkResidualTarget,
        raw: false,
      });

      expect(response.statusCode).toBe(422);
      expect(extractError(response).code).toBe(API_ERROR_CODES.validationError);

      const unchanged = await helpers.getAccount({ id: account.id, raw: true });
      expect(unchanged.type).toBe(ACCOUNT_TYPES.system);
      expect(unchanged.bankDataProviderConnectionId).toBeNull();

      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });
      expect(filterBalanceAdjustments(transactions).length).toBe(0);
    });
  });

  // Monobank linking enqueues a BullMQ job and returns, so the reconciliation
  // contract must hold across the async boundary: bank balance at link time,
  // residual absorb after the worker finishes.
  describe('queued provider (Monobank)', () => {
    const MONOBANK_EXTERNAL_ID = 'linkable-mono-account';

    /** UAH client-info override with a controlled bank balance, in cents. */
    const mockMonobankClientInfo = ({
      balanceCents,
      creditLimitCents = 0,
    }: {
      balanceCents: number;
      creditLimitCents?: number;
    }) =>
      http.get(MONOBANK_URLS_MOCK.clientInfo, () =>
        HttpResponse.json({
          clientId: 'link-test-client',
          name: 'Link Test User',
          webHookUrl: '',
          permissions: '',
          accounts: [
            {
              id: MONOBANK_EXTERNAL_ID,
              sendId: 'link-test-send-id',
              balance: asCents(balanceCents),
              creditLimit: asCents(creditLimitCents),
              type: 'black',
              currencyCode: 980,
              cashbackType: 'Miles',
              maskedPan: [],
              iban: 'UA000000000000000000000000000',
            },
          ],
          jars: [],
        }),
      );

    const buildBankStatementTx = ({
      id,
      time,
      amountCents,
      balanceCents,
    }: {
      id: string;
      time: Date;
      amountCents: number;
      balanceCents: number;
    }): ExternalMonobankTransactionResponse => ({
      id,
      time: Math.floor(time.getTime() / 1000),
      description: 'Statement row',
      mcc: 4829,
      originalMcc: 4829,
      hold: false,
      amount: asCents(amountCents),
      operationAmount: asCents(amountCents),
      currencyCode: 980,
      commissionRate: asCents(0),
      cashbackAmount: asCents(0),
      balance: asCents(balanceCents),
      comment: '',
      receiptId: '',
      invoiceId: '',
      counterEdrpou: '',
      counterIban: '',
      counterName: 'Link Test Counterparty',
    });

    /** The queued sync settles out-of-request; poll Redis for a terminal status. */
    const waitForQueuedSyncToSettle = async ({
      accountId,
      timeoutMs = 10_000,
    }: {
      accountId: string;
      timeoutMs?: number;
    }): Promise<SyncStatus> => {
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        const raw = await redisClient.get(REDIS_KEYS.accountSyncStatus(accountId));
        if (raw) {
          const { status } = JSON.parse(raw) as { status: SyncStatus };
          if (status === SyncStatus.COMPLETED || status === SyncStatus.FAILED) return status;
        }
        await helpers.sleep(150);
      }
      throw new Error(`Queued Monobank sync did not settle within ${timeoutMs}ms for account ${accountId}`);
    };

    const setupMonobankLink = async ({
      initialBalance,
      creditLimit = 0,
      bankBalanceCents,
      bankCreditLimitCents = 0,
      bankStatement,
      apiToken,
      beforeLink,
      residualTarget,
    }: {
      initialBalance: number;
      creditLimit?: number;
      bankBalanceCents: number;
      bankCreditLimitCents?: number;
      bankStatement: ExternalMonobankTransactionResponse[];
      residualTarget?: LinkResidualTarget;
      /** Unique per test: token hash keys the BullMQ queue lane and the client-info cache. */
      apiToken: string;
      beforeLink?: ({ accountId }: { accountId: Accounts['id'] }) => Promise<void>;
    }) => {
      await helpers.addUserCurrencies({ currencyCodes: ['UAH'], raw: true });

      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({
          name: 'Linkable Monobank account',
          currencyCode: 'UAH',
          initialBalance,
          creditLimit,
        }),
        raw: true,
      });

      if (beforeLink) await beforeLink({ accountId: account.id });

      global.mswMockServer.use(
        mockMonobankClientInfo({ balanceCents: bankBalanceCents, creditLimitCents: bankCreditLimitCents }),
        getMonobankTransactionsMock({ response: bankStatement, respectDateRange: true }),
      );

      const { connectionId } = await helpers.bankDataProviders.connectProvider({
        providerType: BANK_PROVIDER_TYPE.MONOBANK,
        credentials: { apiToken },
        raw: true,
      });

      const linkResponse = await helpers.linkAccountToBankConnection({
        id: account.id,
        connectionId,
        externalAccountId: MONOBANK_EXTERNAL_ID,
        residualTarget,
        raw: false,
      });
      expect(linkResponse.statusCode).toBe(200);

      const settled = await waitForQueuedSyncToSettle({ accountId: account.id });
      expect(settled).toBe(SyncStatus.COMPLETED);

      return { account, connectionId };
    };

    it('keeps a manual row typed while the first sync is queued out of the seam, and treats one dated before the link day like one added after the sync', async () => {
      const PRE_LINK_DAYS = [3, 2, 1];
      // Opened at 900, linked to a bank reporting 1000; one 30 expense added over HTTP at `time`.
      // Each run is its own user: the external account can be linked once per user.
      const linkWithManualRow = (params: { apiToken: string; time: Date; addRow: 'while-queued' | 'after-sync' }) =>
        helpers.asBaseCurrencyUser({ currencyCode: global.BASE_CURRENCY.code, fn: () => linkOnce(params) });
      const linkOnce = async ({
        apiToken,
        time,
        addRow,
      }: {
        apiToken: string;
        time: Date;
        addRow: 'while-queued' | 'after-sync';
      }) => {
        await helpers.addUserCurrencies({ currencyCodes: ['UAH'], raw: true });
        const account = await helpers.createAccount({
          payload: helpers.buildAccountPayload({ currencyCode: 'UAH', initialBalance: 900 }),
          raw: true,
        });
        const statement = holdStatement({ rows: [] });
        global.mswMockServer.use(mockMonobankClientInfo({ balanceCents: 100_000 }), statement.handler);
        const { connectionId } = await helpers.bankDataProviders.connectProvider({
          providerType: BANK_PROVIDER_TYPE.MONOBANK,
          credentials: { apiToken },
          raw: true,
        });
        const [category] = await helpers.getCategoriesList();
        const addManualRow = () =>
          helpers.createTransaction({
            payload: helpers.buildTransactionPayload({
              accountId: account.id,
              categoryId: category!.id,
              amount: 30,
              transactionType: TRANSACTION_TYPES.expense,
              time: time.toISOString(),
            }),
            raw: true,
          });

        const linkResponse = await helpers.linkAccountToBankConnection({
          id: account.id,
          connectionId,
          externalAccountId: MONOBANK_EXTERNAL_ID,
          raw: false,
        });
        expect(linkResponse.statusCode).toBe(200);
        try {
          await within({
            promise: statement.requested,
            ms: 5_000,
            what: 'The queued sync did not request the statement',
          });
          if (addRow === 'while-queued') await addManualRow();
        } finally {
          statement.release();
        }
        expect(await waitForQueuedSyncToSettle({ accountId: account.id })).toBe(SyncStatus.COMPLETED);
        if (addRow === 'after-sync') await addManualRow();

        const [linked, rows] = await Promise.all([
          helpers.getAccount({ id: account.id, raw: true }) as unknown as Promise<AccountApiResponse>,
          helpers.getBalanceHistory({ accountId: account.id, raw: true }),
        ]);
        return {
          currentBalance: linked.currentBalance,
          initialBalance: linked.initialBalance,
          bankSeamAt: linked.bankSeamAt,
          chart: PRE_LINK_DAYS.map((daysAgo) =>
            helpers.balanceOn({ rows, date: subDays(startOfDay(new Date()), daysAgo) }),
          ),
        };
      };

      const onLinkDay = await linkWithManualRow({
        apiToken: 'link-mono-token-pending-absorb-link-day',
        time: new Date(),
        addRow: 'while-queued',
      });
      expect(onLinkDay).toMatchObject({
        currentBalance: 1000,
        initialBalance: 1000,
        bankSeamAt: startOfDay(new Date()).toISOString(),
      });

      const twoDaysAgo = addHours(subDays(startOfDay(new Date()), 2), 12);
      const whileQueued = await linkWithManualRow({
        apiToken: 'link-mono-token-pending-absorb-pre-link',
        time: twoDaysAgo,
        addRow: 'while-queued',
      });
      const afterSync = await linkWithManualRow({
        apiToken: 'link-mono-token-pending-absorb-after-sync',
        time: twoDaysAgo,
        addRow: 'after-sync',
      });
      expect(whileQueued).toEqual(afterSync);
      expect(afterSync).toMatchObject({ currentBalance: 1000, initialBalance: 1030 });
    });

    it('updates the balance to the bank figure when the sync window returns no transactions', async () => {
      // Dormant account: the statement window returns zero rows, and the bank
      // balance must still land.
      const { account } = await setupMonobankLink({
        initialBalance: 900,
        bankBalanceCents: 100_000,
        bankStatement: [],
        apiToken: 'link-mono-token-stale-balance',
      });

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

      expect(transactions.length).toBe(0);
      expect(updatedAccount.currentBalance.toNumber()).toBe(1000);
      // The unexplainable +100 must land in the opening balance.
      expect(updatedAccount.initialBalance.toNumber()).toBe(1000);
      expect(readReconciliation(updatedAccount)).toMatchObject({
        pendingAbsorb: false,
        systemBalance: 900,
        externalBalance: 1000,
        difference: 100,
        absorbedResidual: 100,
      });
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );
    });

    it('does not re-import a manually-logged purchase whose bank timestamp falls inside the pre-link window', async () => {
      // Manual row at T, the bank's copy stamped T+30m. Dedup by originalId
      // cannot catch it (manual rows have none), so the sync window must not
      // reach back past the link.
      const manualTime = subMinutes(new Date(), 180);
      const bankTime = subMinutes(new Date(), 150);

      const { account } = await setupMonobankLink({
        initialBalance: 1000,
        bankBalanceCents: 120_000,
        bankStatement: [
          buildBankStatementTx({
            id: 'bank-copy-of-manual-row',
            time: bankTime,
            amountCents: -5_000,
            balanceCents: 120_000,
          }),
        ],
        apiToken: 'link-mono-token-duplicates',
        beforeLink: async ({ accountId }) => {
          await helpers.createTransaction({
            payload: helpers.buildTransactionPayload({
              accountId,
              amount: 50,
              transactionType: TRANSACTION_TYPES.expense,
              time: manualTime.toISOString(),
            }),
            raw: true,
          });
        },
      });

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

      expect(transactions.length).toBe(1);
      expect(transactions.filter((tx) => tx.originalId !== null).length).toBe(0);

      expect(updatedAccount.currentBalance.toNumber()).toBe(1200);
      // Tracked 1000 − 50 = 950 against the bank's 1200: the 250 gap is
      // pre-link history, absorbed into the opening balance.
      expect(updatedAccount.initialBalance.toNumber()).toBe(1250);
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );
    });

    it('keeps the ledger identity when the backfill imports transactions on an empty account', async () => {
      // Empty account: the sync backfills history and force-writes the bank
      // balance from the newest row; the absorb must then explain the rest via
      // the opening balance after the worker finishes, not before.
      const { account } = await setupMonobankLink({
        initialBalance: 500,
        bankBalanceCents: 100_000,
        bankStatement: [
          buildBankStatementTx({
            id: 'backfilled-income',
            time: subDays(new Date(), 5),
            amountCents: 20_000,
            balanceCents: 100_000,
          }),
        ],
        apiToken: 'link-mono-token-backfill',
      });

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

      expect(transactions.length).toBe(1);
      expect(transactions[0]!.originalId).toBe('backfilled-income');

      expect(updatedAccount.currentBalance.toNumber()).toBe(1000);
      // 1000 bank − 200 imported = 800 of opening-balance history.
      expect(updatedAccount.initialBalance.toNumber()).toBe(800);
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );
    });

    it('leaves an account unlinked during its queued first sync without bank rows and with the history rebuilt', async () => {
      await helpers.addUserCurrencies({ currencyCodes: ['UAH'], raw: true });
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({
          name: 'Linkable Monobank account',
          currencyCode: 'UAH',
          initialBalance: 900,
        }),
        raw: true,
      });
      // Tracked 900 − 50 = 850 before the link; the bank says 1000.
      const preLinkHistory = await seedManualHistory({ accountId: account.id, amount: 50 });

      const statement = holdStatement({
        rows: [
          buildBankStatementTx({
            id: 'pre-link-row',
            time: subDays(new Date(), 3),
            amountCents: -2_000,
            balanceCents: 102_000,
          }),
          buildBankStatementTx({ id: 'link-day-row', time: new Date(), amountCents: -2_000, balanceCents: 100_000 }),
        ],
      });
      global.mswMockServer.use(mockMonobankClientInfo({ balanceCents: 100_000 }), statement.handler);

      const { connectionId } = await helpers.bankDataProviders.connectProvider({
        providerType: BANK_PROVIDER_TYPE.MONOBANK,
        credentials: { apiToken: 'link-mono-token-unlink-mid-sync' },
        raw: true,
      });
      const linkResponse = await helpers.linkAccountToBankConnection({
        id: account.id,
        connectionId,
        externalAccountId: MONOBANK_EXTERNAL_ID,
        raw: false,
      });
      expect(linkResponse.statusCode).toBe(200);

      let previewDifference = 0;
      try {
        await within({
          promise: statement.requested,
          ms: 5_000,
          what: 'The queued sync did not request the statement',
        });
        // Typed after the link and dated on the link day: the pending absorb leaves it out, the unlink corrects it.
        await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 30,
            transactionType: TRANSACTION_TYPES.expense,
            time: new Date().toISOString(),
          }),
          raw: true,
        });
        const pending = await helpers.readAccountExternalData({ accountId: account.id });
        const preview = await helpers.getUnlinkPreview({ id: account.id, raw: true });
        // No seam yet, but the unlink stamps one first, so the adjustment is the default.
        expect(preview).toMatchObject({
          difference: 30,
          defaultResidualTarget: 'adjustment',
        });
        expect(preview.manualTransactions).toHaveLength(1);
        previewDifference = preview.difference;
        expect(await helpers.readAccountExternalData({ accountId: account.id })).toEqual(pending);
        expect((await helpers.readAccount({ accountId: account.id })).initialBalance).toBe(900);
        await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });
      } finally {
        statement.release();
      }
      await waitForQueuedSyncToSettle({ accountId: account.id });

      const readAccount = async () =>
        (await helpers.getAccount({ id: account.id, raw: true })) as unknown as AccountApiResponse;
      const unlinked = await readAccount();
      expect(unlinked.type).toBe(ACCOUNT_TYPES.system);
      expect(unlinked.bankSeamAt).toBeNull();

      const rows = await Transactions.findAll({ where: { accountId: account.id }, raw: true });
      expect(rows.filter((tx) => tx.accountType !== ACCOUNT_TYPES.system)).toEqual([]);
      expect(rows.filter((tx) => tx.originalId !== null)).toEqual([]);
      // The link wrote the bank's 1000 inline; unlink absorbs the gap so the ledger identity holds,
      // and corrects the manual row the absorb left out with the difference the preview showed.
      expect(unlinked.currentBalance).toBe(1000);
      expect(unlinked.initialBalance).toBe(1050);
      expect(filterBalanceAdjustments(rows).map((tx) => Number(tx.amount))).toEqual([previewDifference]);
      expect(Math.round(unlinked.initialBalance * 100) + sumSignedCents(rows)).toBe(
        Math.round(unlinked.currentBalance * 100),
      );

      // The history before the link day is rebuilt from the absorbed opening balance: 1000 where it held 850.
      const spendDay = preLinkHistory.at(-1)!;
      const rebuiltSpendDay = (await readPreTodayBalanceRows({ accountId: account.id })).find(
        (row) => row.date === spendDay.date,
      )!;
      expect(rebuiltSpendDay.amountCents / spendDay.amountCents).toBeCloseTo(1000 / 850, 2);

      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.expense,
          time: new Date().toISOString(),
        }),
        raw: true,
      });
      expect((await readAccount()).currentBalance).toBe(unlinked.currentBalance - 30);
    });

    it('never fetches the second chunk of a period load once the account is unlinked', async () => {
      const { connectionId } = await helpers.monobank.pair('link-mono-token-unlink-period-load');
      global.mswMockServer.use(getMonobankTransactionsMock({ response: [] }));
      const { accounts: externalAccounts } = await helpers.bankDataProviders.listExternalAccounts({
        connectionId,
        raw: true,
      });
      const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
        connectionId,
        accountExternalIds: [externalAccounts[0]!.externalId],
        raw: true,
      });
      const accountId = syncedAccounts[0]!.id;

      const statement = holdStatement({
        rows: [
          buildBankStatementTx({
            id: 'period-row',
            time: subDays(new Date(), 5),
            amountCents: -1_000,
            balanceCents: 100_000,
          }),
        ],
      });
      global.mswMockServer.use(statement.handler);

      const load = await helpers.bankDataProviders.loadTransactionsForPeriod({
        connectionId,
        accountId,
        from: subDays(new Date(), 50).toISOString(),
        to: new Date().toISOString(),
        raw: true,
      });
      expect(load.totalBatches).toBe(2);

      try {
        await within({
          promise: statement.requested,
          ms: 5_000,
          what: 'The first chunk did not request the statement',
        });
        await helpers.unlinkAccountFromBankConnection({ id: accountId, raw: true });
      } finally {
        statement.release();
      }
      await waitForQueuedSyncToSettle({ accountId });
      // The second chunk runs right after the first; give it the time to (wrongly) fetch.
      await helpers.sleep(1_000);

      expect(statement.counter.requests).toBe(1);
      const rows = await Transactions.findAll({ where: { accountId }, raw: true });
      expect(rows.filter((tx) => tx.accountType !== ACCOUNT_TYPES.system)).toEqual([]);
      expect(((await helpers.getAccount({ id: accountId, raw: true })) as unknown as AccountApiResponse).type).toBe(
        ACCOUNT_TYPES.system,
      );
    });

    it('loads a period from before the link: merges the bank copy of a manual row, keeps the bank balance and moves only the opening balance', async () => {
      const manualTime = subDays(new Date(), 40);
      const { account, connectionId } = await setupMonobankLink({
        initialBalance: 1000,
        bankBalanceCents: 120_000,
        bankStatement: [
          buildBankStatementTx({
            id: 'pre-link-copy-of-manual-row',
            time: addHours(manualTime, 2),
            amountCents: -5_000,
            balanceCents: 125_000,
          }),
          buildBankStatementTx({
            id: 'pre-link-bank-only',
            time: subDays(new Date(), 35),
            amountCents: -2_000,
            balanceCents: 123_000,
          }),
          buildBankStatementTx({
            id: 'pre-link-near-link',
            time: subDays(new Date(), 2),
            amountCents: -3_000,
            balanceCents: 120_000,
          }),
        ],
        apiToken: 'link-mono-token-pre-link-period-load',
        beforeLink: async ({ accountId }) => {
          await helpers.createTransaction({
            payload: helpers.buildTransactionPayload({
              accountId,
              amount: 50,
              transactionType: TRANSACTION_TYPES.expense,
              time: manualTime.toISOString(),
            }),
            raw: true,
          });
        },
      });

      // The first sync stays at the link: only the manual row, 950 tracked against the bank's 1200.
      const linked = (await Accounts.findByPk(account.id))!;
      expect(linked.currentBalance.toNumber()).toBe(1200);
      expect(linked.initialBalance.toNumber()).toBe(1250);

      const load = await helpers.bankDataProviders.loadTransactionsForPeriod({
        connectionId,
        accountId: account.id,
        from: subDays(new Date(), 45).toISOString(),
        to: subDays(new Date(), 5).toISOString(),
        raw: true,
      });
      const { status } = await helpers.bankDataProviders.waitForSyncJobsToComplete({
        connectionId,
        jobGroupId: load.jobGroupId,
      });
      expect(status).toBe('completed');

      const loaded = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

      expect(
        transactions
          .map((tx) => ({
            originalId: tx.originalId,
            accountType: tx.accountType,
            cents: Money.fromDecimal(tx.amount as unknown as string).toCents(),
          }))
          .toSorted((a, b) => a.originalId!.localeCompare(b.originalId!)),
      ).toEqual([
        { originalId: 'pre-link-bank-only', accountType: ACCOUNT_TYPES.monobank, cents: 2_000 },
        { originalId: 'pre-link-copy-of-manual-row', accountType: ACCOUNT_TYPES.monobank, cents: 5_000 },
      ]);
      // The newest loaded row reports a pre-link 1230, which must not become today's balance.
      expect(loaded.currentBalance.toNumber()).toBe(1200);
      // Only the bank-only 20 is new history: 1250 + 20.
      expect(loaded.initialBalance.toNumber()).toBe(1270);
      expect(loaded.initialBalance.toCents() + sumSignedCents(transactions)).toBe(loaded.currentBalance.toCents());

      // A pre-link bank row never takes a hand-typed row from the link on, which the merge would pull back before the link.
      const [postLinkRow] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 30,
          transactionType: TRANSACTION_TYPES.expense,
          time: new Date().toISOString(),
        }),
        raw: true,
      });
      const nearLinkLoad = await helpers.bankDataProviders.loadTransactionsForPeriod({
        connectionId,
        accountId: account.id,
        from: subDays(new Date(), 5).toISOString(),
        to: new Date().toISOString(),
        raw: true,
      });
      await helpers.bankDataProviders.waitForSyncJobsToComplete({ connectionId, jobGroupId: nearLinkLoad.jobGroupId });

      const postLinkAfter = (await Transactions.findByPk(postLinkRow!.id))!;
      expect(postLinkAfter.accountType).toBe(ACCOUNT_TYPES.system);
      expect(postLinkAfter.time.toISOString()).toBe(new Date(postLinkRow!.time).toISOString());
      expect(await Transactions.count({ where: { accountId: account.id, originalId: 'pre-link-near-link' } })).toBe(1);
      const afterNearLink = (await Accounts.findByPk(account.id))!;
      expect(afterNearLink.currentBalance.toNumber()).toBe(1200);
      expect(afterNearLink.initialBalance.toNumber()).toBe(1300);

      // Until the first sync runs the link absorb, a picked pre-link period is refused and "All available" starts at the link.
      await helpers.markFirstSyncPending({ accountId: account.id });
      const refused = await helpers.bankDataProviders.loadTransactionsForPeriod({
        connectionId,
        accountId: account.id,
        from: subDays(new Date(), 10).toISOString(),
        to: new Date().toISOString(),
      });
      expect(refused.statusCode).toBe(422);
      expect(extractError(refused).message).toBe(t({ key: 'bankDataProviders.loadBeforeLinkAwaitingFirstSync' }));

      const allHistory = await helpers.bankDataProviders.loadTransactionsForPeriod({
        connectionId,
        accountId: account.id,
        from: subDays(new Date(), 400).toISOString(),
        to: new Date().toISOString(),
        allHistory: true,
        raw: true,
      });
      expect(allHistory.totalBatches).toBe(1);
      await helpers.bankDataProviders.waitForSyncJobsToComplete({ connectionId, jobGroupId: allHistory.jobGroupId });
    });

    it('anchors the seam on the bank balance when a connect-flow relink syncs no rows', async () => {
      const { account, connectionId } = await setupMonobankLink({
        initialBalance: 900,
        bankBalanceCents: 100_000,
        bankStatement: [],
        apiToken: 'link-mono-token-relink-empty-statement',
      });
      await helpers.unlinkAccountFromBankConnection({ id: account.id, raw: true });
      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 100,
          transactionType: TRANSACTION_TYPES.expense,
          time: new Date().toISOString(),
        }),
        raw: true,
      });

      await helpers.bankDataProviders.connectSelectedAccounts({
        connectionId,
        accountExternalIds: [MONOBANK_EXTERNAL_ID],
        raw: true,
      });

      // Bank 1000 with the −100 row from the link day on: S = 1100, which is the opening balance.
      const relinked = (await helpers.getAccount({ id: account.id, raw: true })) as unknown as AccountApiResponse;
      expect(relinked.bankSeamAt).not.toBeNull();
      expect(relinked.currentBalance).toBe(1000);
      expect(relinked.initialBalance).toBe(1100);
    });

    it("records the residual as one adjustment row once the queue finishes when residualTarget is 'adjustment'", async () => {
      // Tracked 1000 − 50 = 950, bank says 1000: a +50 residual.
      let preLinkBalanceRows: Awaited<ReturnType<typeof readPreTodayBalanceRows>> = [];

      const { account } = await setupMonobankLink({
        initialBalance: 1000,
        bankBalanceCents: 100_000,
        bankStatement: [],
        apiToken: 'link-mono-token-adjustment',
        residualTarget: 'adjustment',
        beforeLink: async ({ accountId }) => {
          preLinkBalanceRows = await seedManualHistory({ accountId, amount: 50 });
        },
      });

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });
      const reconciliation = readReconciliation(updatedAccount);

      const adjustments = filterBalanceAdjustments(transactions);
      expect(adjustments.length).toBe(1);
      expect(adjustments[0]!.transactionType).toBe(TRANSACTION_TYPES.income);
      expect(Number(adjustments[0]!.amount)).toBe(50);
      expect(new Date(adjustments[0]!.time).toISOString()).toBe(updatedAccount.externalData!.bankConnection!.linkedAt);

      expect(reconciliation.pendingAbsorb).toBe(false);
      expect(reconciliation.adjustmentTransactionId).toBe(adjustments[0]!.id);
      expect(reconciliation).not.toHaveProperty('absorbedResidual');

      expect(updatedAccount.initialBalance.toNumber()).toBe(1000);
      expect(updatedAccount.currentBalance.toNumber()).toBe(1000);
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );

      expect(preLinkBalanceRows.length).toBeGreaterThan(0);
      expect(await readPreTodayBalanceRows({ accountId: account.id })).toEqual(
        expect.arrayContaining(preLinkBalanceRows),
      );

      const todayRow = await readTodayBalanceRow({ accountId: account.id });
      expect(todayRow!.amount.toCents()).toBe(updatedAccount.refCurrentBalance.toCents());
    });
    // Stored balances include the credit limit, so linking adopts the bank's
    // limit and rebases the stored balance before comparing own funds.
    describe('credit limit adoption', () => {
      it('drops the system limit when the bank card has none and records the own-funds residual as an adjustment', async () => {
        // Stored 20,000 − 4,497.52 = 15,502.48 with a 50,000 limit (−34,497.52 own funds); bank own funds 0.
        const { account } = await setupMonobankLink({
          initialBalance: 20_000,
          creditLimit: 50_000,
          bankBalanceCents: 0,
          bankStatement: [],
          apiToken: 'link-mono-token-drop-credit-limit',
          residualTarget: 'adjustment',
          beforeLink: async ({ accountId }) => {
            await seedManualHistory({ accountId, amount: 4_497.52 });
          },
        });

        const updatedAccount = (await Accounts.findByPk(account.id))!;
        const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

        const adjustments = filterBalanceAdjustments(transactions);
        expect(adjustments.length).toBe(1);
        expect(adjustments[0]!.transactionType).toBe(TRANSACTION_TYPES.income);
        expect(Number(adjustments[0]!.amount)).toBe(34497.52);

        expect(updatedAccount.creditLimit.toNumber()).toBe(0);
        expect(updatedAccount.currentBalance.toNumber()).toBe(0);
        expect(updatedAccount.initialBalance.toNumber()).toBe(-30_000);
        expect(readReconciliation(updatedAccount)).toMatchObject({
          systemBalance: -34_497.52,
          externalBalance: 0,
          difference: 34_497.52,
        });
        expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
          updatedAccount.currentBalance.toCents(),
        );
      });

      it("adopts the bank card's limit and records only the own-funds gap as an adjustment", async () => {
        // System own funds 4,000 with no limit; bank 60,000 with a 50,000 limit → 10,000 own funds.
        const { account } = await setupMonobankLink({
          initialBalance: 4_000,
          bankBalanceCents: 6_000_000,
          bankCreditLimitCents: 5_000_000,
          bankStatement: [],
          apiToken: 'link-mono-token-adopt-credit-limit',
          residualTarget: 'adjustment',
        });

        const updatedAccount = (await Accounts.findByPk(account.id))!;
        const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

        const adjustments = filterBalanceAdjustments(transactions);
        expect(adjustments.length).toBe(1);
        expect(adjustments[0]!.transactionType).toBe(TRANSACTION_TYPES.income);
        expect(Number(adjustments[0]!.amount)).toBe(6000);

        expect(updatedAccount.creditLimit.toNumber()).toBe(50_000);
        expect(updatedAccount.currentBalance.toNumber()).toBe(60_000);
        expect(updatedAccount.initialBalance.toNumber()).toBe(54_000);
        expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
          updatedAccount.currentBalance.toCents(),
        );
      });

      it('absorbs the own-funds residual into the opening balance by default when the limit changes', async () => {
        const { account } = await setupMonobankLink({
          initialBalance: 20_000,
          creditLimit: 50_000,
          bankBalanceCents: 0,
          bankStatement: [],
          apiToken: 'link-mono-token-credit-limit-opening',
          beforeLink: async ({ accountId }) => {
            await seedManualHistory({ accountId, amount: 4_497.52 });
          },
        });

        const updatedAccount = (await Accounts.findByPk(account.id))!;
        const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

        expect(filterBalanceAdjustments(transactions).length).toBe(0);
        expect(updatedAccount.creditLimit.toNumber()).toBe(0);
        expect(updatedAccount.currentBalance.toNumber()).toBe(0);
        expect(updatedAccount.initialBalance.toNumber()).toBe(4_497.52);
        expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
          updatedAccount.currentBalance.toCents(),
        );
      });
    });
  });

  describe('inline provider (Walutomat)', () => {
    it('does not re-import a manually-logged expense whose bank timestamp falls inside the pre-link window', async () => {
      // Manual row at T, the bank's copy stamped T+30m. Dedup by originalId
      // cannot catch it (manual rows have none), so the sync window must not
      // reach back past the link.
      const manualTime = subMinutes(new Date(), 180);
      const bankTime = subMinutes(new Date(), 150);

      await helpers.addUserCurrencies({ currencyCodes: ['EUR'], raw: true });

      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({
          name: 'Linkable Walutomat account',
          currencyCode: 'EUR',
          initialBalance: 1000,
        }),
        raw: true,
      });

      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 50,
          transactionType: TRANSACTION_TYPES.expense,
          time: manualTime.toISOString(),
        }),
        raw: true,
      });

      global.mswMockServer.use(
        getWalutomatHistoryMock({
          response: getMockedWalutomatHistory({
            amount: 1,
            currency: 'EUR',
            overrides: [
              {
                transactionId: 'bank-copy-of-manual-row',
                ts: bankTime.toISOString(),
                operationAmount: '-50.00',
                operationType: 'PAYOUT',
                operationDetailedType: 'PAYOUT',
              },
            ],
          }),
          respectDateRange: true,
        }),
        getWalutomatBalancesMock({
          response: [
            { currency: 'EUR', balanceTotal: '1200.00', balanceAvailable: '1200.00', balanceReserved: '0.00' },
          ],
        }),
      );

      const { connectionId } = await helpers.walutomat.pair();

      const linkResponse = await helpers.linkAccountToBankConnection({
        id: account.id,
        connectionId,
        externalAccountId: 'wallet-eur',
        raw: false,
      });
      expect(linkResponse.statusCode).toBe(200);

      const updatedAccount = (await Accounts.findByPk(account.id))!;
      const transactions = await Transactions.findAll({ where: { accountId: account.id }, raw: true });

      expect(transactions.length).toBe(1);
      expect(transactions.filter((tx) => tx.originalId !== null).length).toBe(0);

      expect(updatedAccount.currentBalance.toNumber()).toBe(1200);
      // Tracked 1000 − 50 = 950 against the bank's 1200: the 250 gap is
      // pre-link history, absorbed into the opening balance.
      expect(updatedAccount.initialBalance.toNumber()).toBe(1250);
      expect(updatedAccount.initialBalance.toCents() + sumSignedCents(transactions)).toBe(
        updatedAccount.currentBalance.toCents(),
      );
    });
  });

  // Loan and vehicle balances are owned by their dedicated flows, so a bank sync
  // force-writing `currentBalance` would desync the managed anchor.
  describe('dedicated-flow accounts are rejected up front', () => {
    const connectLunchFlow = async () => {
      await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
      const { connectionId } = await helpers.bankDataProviders.connectProvider({
        providerType: BANK_PROVIDER_TYPE.LUNCHFLOW,
        credentials: { apiKey: VALID_LUNCHFLOW_API_KEY },
        raw: true,
      });
      return connectionId;
    };

    const expectLinkRejected = async ({ accountId, connectionId }: { accountId: string; connectionId: string }) => {
      const response = await helpers.linkAccountToBankConnection({
        id: accountId,
        connectionId,
        externalAccountId: LUNCHFLOW_EXTERNAL_ACCOUNT_ID,
        raw: false,
      });

      expect(response.statusCode).toBe(422);
      expect(extractError(response).code).toBe(API_ERROR_CODES.validationError);
      return response;
    };

    it('rejects linking a loan-category account', async () => {
      const connectionId = await connectLunchFlow();
      const loan = await helpers.createLoan({
        payload: helpers.buildCreateLoanPayload({
          currencyCode: 'USD',
          initialBalance: 1_000,
          originalPrincipal: 1_000,
        }),
        raw: true,
      });

      await expectLinkRejected({ accountId: loan.id, connectionId });
    });

    it('rejects linking a vehicle-category account', async () => {
      const connectionId = await connectLunchFlow();
      const vehicle = await helpers.createVehicle({
        name: 'Toyota Camry 2020',
        currencyCode: 'USD',
        make: 'Toyota',
        model: 'Camry',
        year: 2020,
        vehicleClass: VEHICLE_CLASS.sedan,
        purchasePrice: 25_000,
        purchaseDate: format(subYears(new Date(), 3), 'yyyy-MM-dd'),
        raw: true,
      });

      await expectLinkRejected({ accountId: vehicle.accountId, connectionId });
    });

    it('rejects linking an asset-category account', async () => {
      const connectionId = await connectLunchFlow();
      const asset = await helpers.createAccount({
        payload: helpers.buildAccountPayload({
          accountCategory: ACCOUNT_CATEGORIES.asset,
          currencyCode: 'USD',
          initialBalance: 1_000,
        }),
        raw: true,
      });

      const response = await expectLinkRejected({ accountId: asset.id, connectionId });
      expect(extractError(response).message).toBe(t({ key: 'accounts.valueTrackedBankLinkNotAllowed' }));
      expect((await helpers.getAccount({ id: asset.id, raw: true })).type).toBe(ACCOUNT_TYPES.system);
    });
  });
});
