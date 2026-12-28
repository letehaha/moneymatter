import {
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_TYPES,
  SUBSCRIPTION_WEEKEND_SHIFTS,
  TRANSACTION_TYPES,
  type CreateBudgetPlanPayload,
  type RecordId,
} from '@bt/shared/types';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { startOfDay } from 'date-fns';

const date = (day: string) => `2026-10-${day}`;
const noon = (day: string) => `${date(day)}T12:00:00Z`;

const setup = async ({
  settings = { includeExpectedRecurringIncome: true },
  timezone = 'UTC',
}: { settings?: Partial<CreateBudgetPlanPayload>; timezone?: string } = {}) => {
  await helpers.patchUserSettings({ patch: { timezone } });
  const account = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ initialBalance: 0 }),
    raw: true,
  });
  const { plan } = await helpers.createBudgetPlan({
    payload: { poolEnabled: true, epochDate: '2026-09-01', ...settings, accountIds: [account.id] },
    raw: true,
  });
  const planId = plan.id;
  const periods = await helpers.listBudgetPlanPeriods({ planId, raw: true });
  const index = periods.findIndex((period) => period.isCurrent);
  const [past, current, next] = [periods[index - 1]!, periods[index]!, periods[index + 1]!];
  const view = ({ periodId = current.id }: { periodId?: string } = {}) =>
    helpers.getBudgetPlanPeriodView({ planId, periodId, raw: true });
  const cash = ({ periodId = current.id }: { periodId?: string } = {}) =>
    helpers.getBudgetPlanPeriodCashSummary({ planId, periodId, raw: true });
  const schedule = ({
    dueDate,
    ...overrides
  }: Partial<Parameters<typeof helpers.createSubscription>[0]> & { dueDate: string }) =>
    helpers.createSubscription({
      name: 'Test salary',
      accountId: account.id,
      startDate: dueDate,
      dueDate,
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      transactionType: TRANSACTION_TYPES.income,
      expectedCurrencyCode: global.BASE_CURRENCY.code,
      expectedAmount: 1000,
      ...overrides,
      raw: true,
    });
  const transaction = async (payload: Omit<Parameters<typeof helpers.buildTransactionPayload>[0], 'accountId'>) => {
    const [row] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        transactionType: TRANSACTION_TYPES.income,
        ...payload,
      }),
      raw: true,
    });
    return row;
  };
  const line = async ({ name }: { name: string }) => {
    const category = await helpers.addCustomCategory({ name, color: '#222222', raw: true });
    const { id } = await helpers.createBudgetPlanLine({
      planId,
      payload: { name, categoryIds: [category.id] },
      raw: true,
    });
    return { id, categoryId: category.id };
  };
  const assign = ({ lineId, amount, periodId = current.id }: { lineId: string; amount: number; periodId?: string }) =>
    helpers.setBudgetAssignment({ planId, periodId, lineId, payload: { scope: 'this_period', amount }, raw: true });
  return { account, plan, planId, current, next, past, view, cash, schedule, transaction, line, assign };
};

const exclude = ({ id }: { id: RecordId }) =>
  helpers.updateTransaction({ id, payload: { excludeFromStats: true }, raw: true });

describe('Expected recurring income in the budget pool', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date(noon('12')),
      doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick', 'performance'],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opts in only when pooling and carries forecast funding through later assignments', async () => {
    const { plan, planId, current, next, view, cash, schedule, line, assign } = await setup({
      settings: { carryPolicy: 'floor', poolEnabled: false, includeExpectedRecurringIncome: true },
    });
    expect(plan.includeExpectedRecurringIncome).toBe(false);
    const patch = (payload: Record<string, unknown>) => helpers.updateBudgetPlan({ planId, payload, raw: true });
    await patch({ poolEnabled: true });
    await schedule({ dueDate: current.startDate });
    const actualOnly = await view();
    expect(actualOnly).toMatchObject({ pool: { expectedRecurringIncome: null, readyToAssign: 0 } });
    const actualOnlyCash = await cash();
    expect(actualOnlyCash.upcoming).toEqual({ income: 1000, expense: 0 });
    const nextCash = {
      upcoming: { income: 1000, expense: 0 },
      scheduledPayments: { received: 0, paid: 0, incoming: 1000, outgoing: 0 },
      cashForecast: null,
    };
    expect(await cash({ periodId: next.id })).toEqual(nextCash);

    await patch({ includeExpectedRecurringIncome: true });
    expect((await helpers.getBudgetPlan({ planId, raw: true })).plan.includeExpectedRecurringIncome).toBe(true);
    expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 1000, readyToAssign: 1000 });
    expect(await cash({ periodId: next.id })).toEqual(nextCash);
    expect((await patch({ poolEnabled: false })).plan.includeExpectedRecurringIncome).toBe(false);
    expect((await patch({ includeExpectedRecurringIncome: true })).plan.includeExpectedRecurringIncome).toBe(false);
    expect((await view()).pool).toBeNull();
    expect((await cash()).upcoming).toEqual(actualOnlyCash.upcoming);
    await patch({ poolEnabled: true });
    expect((await view()).pool).toEqual(actualOnly.pool);

    const { id: lineId } = await line({ name: 'Rent' });
    await patch({ includeExpectedRecurringIncome: true });
    await assign({ lineId, amount: 750 });
    await assign({ lineId, periodId: next.id, amount: 600 });
    expect((await view()).pool).toMatchObject({ readyToAssign: 250, committedLater: 0 });
    expect((await view({ periodId: next.id })).pool).toMatchObject({
      readyToAssign: 650,
      expectedRecurringIncome: 1000,
      balance: { cash: 0, drift: 0, expectedRecurringIncome: 2000 },
      flow: { leftOver: 250, income: 0 },
    });
  });

  it('forecasts semi-monthly income across a month boundary and keeps line income out of the pool', async () => {
    const { planId, current, past, next, view, cash, schedule, transaction, line } = await setup();
    const semiMonthly = await Promise.all([
      schedule({
        dueDate: date('16'),
        frequency: SUBSCRIPTION_FREQUENCIES.semiMonthly,
        anchorDay: 16,
        secondAnchorDay: 31,
        weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.after,
        expectedAmount: 200,
      }),
      schedule({
        dueDate: '2026-11-01',
        frequency: SUBSCRIPTION_FREQUENCIES.semiMonthly,
        anchorDay: 1,
        secondAnchorDay: 15,
        weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
      }),
    ]);
    expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 1200, readyToAssign: 1200 });
    expect((await view({ periodId: next.id })).pool).toMatchObject({
      expectedRecurringIncome: 1600,
      readyToAssign: 2800,
    });
    await Promise.all(semiMonthly.map(({ id }) => helpers.deleteSubscription({ id, raw: true })));

    const { categoryId } = await line({ name: 'Household bills' });
    const dueDate = date('05');
    const [freelance] = await Promise.all([
      schedule({ dueDate, categoryId }),
      schedule({ name: 'Accountless income', dueDate: date('15'), accountId: null, categoryId, expectedAmount: 60 }),
      schedule({
        dueDate,
        accountId: null,
        categoryId,
        transactionType: TRANSACTION_TYPES.expense,
        expectedAmount: 30,
      }),
      schedule({ dueDate, accountId: null, transactionType: TRANSACTION_TYPES.expense }),
      schedule({ dueDate, expectedAmount: 500 }),
      schedule({ dueDate: next.startDate, expectedAmount: 200 }),
    ]);
    expect((await view()).pool).toMatchObject({ readyToAssign: 500, expectedRecurringIncome: 500 });
    expect((await cash()).upcoming).toEqual({ income: 1560, expense: 30 });
    const scheduled = await helpers.getBudgetPlanScheduled({ planId, periodId: current.id, raw: true });
    expect(scheduled.items).toContainEqual(expect.objectContaining({ name: 'Accountless income', amount: 60 }));
    expect(await cash({ periodId: past.id })).toMatchObject({
      upcoming: { income: 0, expense: 0 },
      cashForecast: null,
    });

    const paid = await transaction({ amount: 1000, categoryId, time: noon('05') });
    await helpers.linkTransactionsToSubscription({ id: freelance.id, transactionIds: [paid.id], raw: true });
    expect(await view()).toMatchObject({
      pool: { readyToAssign: 500, expectedRecurringIncome: 500 },
      lines: [{ activity: 1000 }],
    });
    expect((await cash()).upcoming).toEqual({ income: 560, expense: 30 });
  });

  it('replaces estimates with same-day plans and linked receipts while keeping cash reconciled', async () => {
    const { planId, current, view, cash, schedule, transaction, line, assign } = await setup();
    const [automatic, manual] = await Promise.all([
      schedule({
        dueDate: date('03'),
        expectedAmount: 5000,
        matchingRules: { rules: [{ field: 'note', operator: 'contains_any', value: ['Fictional employer'] }] },
      }),
      schedule({ type: SUBSCRIPTION_TYPES.bill, dueDate: date('12'), expectedAmount: 2400 }),
    ]);
    const { id: lineId } = await line({ name: 'Living expenses' });
    await assign({ lineId, amount: 7000 });

    const expectPool = async ({
      actual,
      expected,
      remainder,
    }: {
      actual: number;
      expected: number;
      remainder: number;
    }) => {
      expect((await cash()).upcoming).toMatchObject({ income: expected });
      expect(await view()).toMatchObject({
        pool: {
          readyToAssign: remainder,
          expectedRecurringIncome: expected,
          flow: { income: actual },
          balance: { cash: actual, inLines: 7000, drift: 0 },
        },
      });
    };
    await expectPool({ actual: 0, expected: 7400, remainder: 400 });
    const earlierReceipt = await transaction({ amount: 4900, time: noon('03'), note: 'Fictional employer' });
    await expectPool({ actual: 4900, expected: 2400, remainder: 300 });
    expect((await helpers.getSubscriptionById({ id: automatic.id, raw: true })).expectedAmount).toBe(5000);

    const offDate = await transaction({ amount: 2100, time: noon('20'), isPlanned: true });
    await helpers.linkTransactionsToSubscription({ id: manual.id, transactionIds: [offDate.id], raw: true });
    await expectPool({ actual: 4900, expected: 2400, remainder: 300 });

    const planned = await transaction({ amount: 2300, time: noon('12'), isPlanned: true });
    await helpers.linkTransactionsToSubscription({ id: manual.id, transactionIds: [planned.id], raw: true });
    await expectPool({ actual: 4900, expected: 2300, remainder: 200 });
    const scheduled = await helpers.getBudgetPlanScheduled({ planId, periodId: current.id, raw: true });
    expect(scheduled.items.filter((item) => item.date === date('12'))).toMatchObject([
      { id: planned.id, source: 'planned', amount: 2300 },
    ]);
    const drilldown = (scope: string) =>
      helpers.getBudgetPeriodTransactions({ planId, periodId: current.id, scope, raw: true });
    expect(await drilldown('incoming')).toMatchObject({
      total: 1,
      transactions: [{ id: planned.id }],
      paymentRows: [{ transactionId: planned.id }],
    });

    const received = await transaction({ amount: 2435, time: noon('12') });
    await expectPool({ actual: 7335, expected: 2300, remainder: 2635 });
    await helpers.linkTransactionsToSubscription({ id: manual.id, transactionIds: [received.id], raw: true });
    await expectPool({ actual: 7335, expected: 0, remainder: 335 });

    const bill = await schedule({ dueDate: date('10'), transactionType: TRANSACTION_TYPES.expense });
    const charge = await transaction({ amount: 85, time: noon('10'), transactionType: TRANSACTION_TYPES.expense });
    const { periods } = await helpers.getSubscriptionById({ id: bill.id, raw: true });
    await helpers.markSubscriptionPeriodPaid({
      id: bill.id,
      periodId: periods[0]!.id,
      transactionId: charge.id,
      raw: true,
    });
    await helpers.toggleSubscriptionActive({ id: bill.id, isActive: false, raw: true });
    expect((await cash()).scheduledPayments).toEqual({ received: 7335, paid: 85, incoming: 0, outgoing: 0 });
    expect(await drilldown('received')).toMatchObject({
      total: 2,
      transactions: [{ id: received.id }, { amount: 4900 }],
      paymentRows: [{ transactionId: received.id }, { transactionId: earlierReceipt.id }],
    });
    expect(await drilldown('paid')).toMatchObject({ total: 1, transactions: [{ id: charge.id, amount: 85 }] });
    expect(await drilldown('incoming')).toMatchObject({ total: 0, transactions: [], paymentRows: [] });
  });

  it('projects overdue bills and later receipts without counting assigned bills twice, and keeps transactions excluded from stats out of income and spending', async () => {
    const { planId, current, past, view, cash, schedule, transaction, line, assign } = await setup({ settings: {} });
    const drilldown = (scope: string) =>
      helpers.getBudgetPeriodTransactions({ planId, periodId: current.id, scope, raw: true });
    const { id: lineId, categoryId } = await line({ name: 'Household bills' });
    const pastNoon = `${past.startDate}T12:00:00Z`;
    await transaction({ amount: 500, time: pastNoon });
    await transaction({ amount: 1000, time: noon('03') });
    await transaction({ amount: 50, time: noon('04'), categoryId, transactionType: TRANSACTION_TYPES.expense });
    const [salary, overdue, laterBill] = await Promise.all([
      schedule({ dueDate: date('25'), expectedAmount: 500 }),
      schedule({
        dueDate: past.startDate,
        endDate: past.startDate,
        maxOccurrences: 1,
        transactionType: TRANSACTION_TYPES.expense,
        expectedAmount: 100,
      }),
      schedule({ dueDate: date('20'), categoryId, transactionType: TRANSACTION_TYPES.expense, expectedAmount: 150 }),
      schedule({ name: 'Missed bonus', dueDate: past.startDate, maxOccurrences: 1, expectedAmount: 2000 }),
    ]);
    await assign({ lineId, amount: 250 });
    expect(await cash()).toEqual({
      upcoming: { income: 500, expense: 250 },
      scheduledPayments: { received: 0, paid: 0, incoming: 500, outgoing: 150 },
      cashForecast: { openingBalance: 500, income: 1500, spending: 350, otherMovements: 0, closingBalance: 1650 },
    });
    expect(await drilldown('incoming')).toMatchObject({
      total: 1,
      transactions: [],
      paymentRows: [{ estimate: { subscriptionId: salary.id, date: date('25'), amount: 500 } }],
    });
    expect(await drilldown('outgoing')).toMatchObject({
      total: 1,
      transactions: [],
      paymentRows: [{ estimate: { subscriptionId: laterBill.id, date: date('20'), amount: -150 } }],
    });
    const actualPool = (await view()).pool!;
    const actualCash = await cash();
    await helpers.updateBudgetPlan({ planId, payload: { includeExpectedRecurringIncome: true }, raw: true });
    expect((await view()).pool).toMatchObject({
      expectedRecurringIncome: 500,
      readyToAssign: actualPool.readyToAssign + 500,
    });
    expect(await cash()).toEqual(actualCash);
    await helpers.updateBudgetPlan({ planId, payload: { includeExpectedRecurringIncome: false }, raw: true });

    const rent = await transaction({ amount: 100, time: pastNoon, transactionType: TRANSACTION_TYPES.expense });
    await helpers.linkTransactionsToSubscription({ id: overdue.id, transactionIds: [rent.id], raw: true });
    expect((await cash({ periodId: past.id })).scheduledPayments).toEqual({
      received: 0,
      paid: 100,
      incoming: 0,
      outgoing: 0,
    });
    expect(await cash()).toMatchObject({
      upcoming: { income: 500, expense: 150 },
      cashForecast: { openingBalance: 400, closingBalance: 1650 },
    });

    const receipt = await transaction({ amount: 450, time: noon('25') });
    await helpers.linkTransactionsToSubscription({ id: salary.id, transactionIds: [receipt.id], raw: true });
    expect(await cash()).toMatchObject({
      upcoming: { income: 0, expense: 150 },
      scheduledPayments: { received: 0, paid: 0, incoming: 450, outgoing: 150 },
      cashForecast: { openingBalance: 400, income: 1450, closingBalance: 1600 },
    });
    expect((await view()).pool).toMatchObject({ balance: { cash: 1350 } });
    expect(await drilldown('incoming')).toMatchObject({
      total: 1,
      transactions: [{ id: receipt.id, amount: 450 }],
      paymentRows: [{ transactionId: receipt.id }],
    });
    expect(await drilldown('received')).toMatchObject({ total: 0, transactions: [] });

    const expense = (payload: Parameters<typeof transaction>[0]) =>
      transaction({ ...payload, transactionType: TRANSACTION_TYPES.expense });
    const forecast = async () => (await cash()).cashForecast;

    await expense({ amount: 100, time: noon('03') });
    const excludedExpense = await expense({ amount: 400, time: noon('04') });
    const excludedIncome = await transaction({ amount: 200, time: noon('05') });
    const balances = { openingBalance: 400, closingBalance: 1300 };
    expect(await forecast()).toEqual({ ...balances, income: 1650, spending: 750, otherMovements: 0 });

    await exclude(excludedExpense);
    expect(await forecast()).toEqual({ ...balances, income: 1650, spending: 350, otherMovements: -400 });

    await exclude(excludedIncome);
    expect(await forecast()).toEqual({ ...balances, income: 1450, spending: 350, otherMovements: -200 });

    const original = await expense({ amount: 60, time: noon('06') });
    const refund = await transaction({ amount: 60, time: noon('07') });
    await helpers.createSingleRefund({ originalTxId: original.id, refundTxId: refund.id }, true);
    expect(await forecast()).toEqual({ ...balances, income: 1510, spending: 410, otherMovements: -200 });

    await exclude(original);
    expect(await forecast()).toEqual({ ...balances, income: 1450, spending: 350, otherMovements: -200 });

    await exclude(receipt);
    expect(await cash()).toMatchObject({
      scheduledPayments: { received: 0, paid: 0, incoming: 0, outgoing: 150 },
      cashForecast: { ...balances, income: 1000, spending: 350, otherMovements: 250 },
    });
    expect(await drilldown('incoming')).toMatchObject({ total: 0, transactions: [], paymentRows: [] });
    await exclude(rent);
    expect((await cash({ periodId: past.id })).scheduledPayments).toEqual({
      received: 0,
      paid: 0,
      incoming: 0,
      outgoing: 0,
    });

    const bonus = await schedule({ name: 'Test bonus', dueDate: date('22'), expectedAmount: 300 });
    const plannedBonus = await transaction({ amount: 320, time: noon('22'), isPlanned: true });
    await helpers.linkTransactionsToSubscription({ id: bonus.id, transactionIds: [plannedBonus.id], raw: true });
    expect(await cash()).toMatchObject({
      upcoming: { income: 320, expense: 150 },
      scheduledPayments: { incoming: 320, outgoing: 150 },
      cashForecast: { openingBalance: 400, closingBalance: 1620, income: 1320, spending: 350, otherMovements: 250 },
    });

    await exclude(plannedBonus);
    expect(await cash()).toMatchObject({
      upcoming: { income: 0, expense: 150 },
      scheduledPayments: { incoming: 0, outgoing: 150 },
      cashForecast: { openingBalance: 400, closingBalance: 1620, income: 1000, spending: 350, otherMovements: 570 },
    });
    expect(await drilldown('incoming')).toMatchObject({ total: 0, transactions: [], paymentRows: [] });
    await helpers.updateBudgetPlan({ planId, payload: { includeExpectedRecurringIncome: true }, raw: true });
    expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 0 });

    const plannedBill = await expense({ amount: 150, time: noon('20'), isPlanned: true, categoryId });
    await helpers.linkTransactionsToSubscription({ id: laterBill.id, transactionIds: [plannedBill.id], raw: true });
    await exclude(plannedBill);
    const withoutBill = {
      upcoming: { income: 0, expense: 0 },
      scheduledPayments: { incoming: 0, outgoing: 0 },
      cashForecast: { openingBalance: 400, closingBalance: 1470, income: 1000, spending: 350, otherMovements: 420 },
    };
    expect(await cash()).toMatchObject(withoutBill);

    // A day off the due date, it still stands in for the bill.
    await helpers.updateTransaction({ id: plannedBill.id, payload: { time: noon('21') }, raw: true });
    expect(await cash()).toMatchObject(withoutBill);
  });

  it('filters ineligible schedules and applies recurrence caps and currency conversion in a 14-day period', async () => {
    const start = date('01');
    const { planId, account, current, next, schedule, view } = await setup({
      settings: {
        cadence: 'days',
        intervalN: 14,
        anchorDate: start,
        epochDate: start,
        includeExpectedRecurringIncome: true,
      },
    });
    const [outside, excluded] = await Promise.all([
      helpers.createAccount({ raw: true }),
      helpers.createAccount({ raw: true }),
    ]);
    await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id, excluded.id], raw: true });
    await helpers.updateAccount({ id: excluded.id, payload: { excludeFromStats: true }, raw: true });
    const [weekly, inactive, boundary] = await Promise.all([
      schedule({ dueDate: date('03'), frequency: SUBSCRIPTION_FREQUENCIES.weekly, maxOccurrences: 2 }),
      schedule({ dueDate: date('06') }),
      schedule({ dueDate: current.endDate, expectedAmount: 250 }),
      schedule({ dueDate: date('07'), accountId: excluded.id }),
      schedule({ dueDate: date('07'), accountId: outside.id }),
      schedule({ dueDate: date('08'), accountId: null }),
      schedule({ dueDate: date('08'), transactionType: TRANSACTION_TYPES.expense }),
      schedule({ dueDate: date('09'), endDate: date('08'), startDate: start }),
    ]);
    await helpers.toggleSubscriptionActive({ id: inactive.id, isActive: false, raw: true });
    expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 2000, readyToAssign: 2000 });

    const { periods } = await helpers.getSubscriptionById({ id: weekly.id, raw: true });
    await helpers.skipSubscriptionPeriod({ id: weekly.id, periodId: periods[0]!.id, raw: true });
    expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 1000, readyToAssign: 1000 });
    expect((await view({ periodId: next.id })).pool).toMatchObject({
      expectedRecurringIncome: 250,
      readyToAssign: 1250,
    });

    await helpers.seedUsdExchangeRates({
      date: startOfDay(new Date()),
      ratesPerUsd: { AED: helpers.AED_PER_USD, INR: helpers.INR_PER_USD_AFTER },
    });
    await helpers.addUserCurrencies({ currencyCodes: ['INR'] });
    await helpers.updateSubscription({ id: boundary.id, expectedAmount: 64, expectedCurrencyCode: 'INR', raw: true });
    expect((await view({ periodId: next.id })).pool).toMatchObject({
      expectedRecurringIncome: 64 * helpers.INR_TO_AED_AFTER,
    });

    const foreign = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ currencyCode: 'INR', initialBalance: 0 }),
      raw: true,
    });
    await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id, excluded.id, foreign.id], raw: true });
    const laterSalary = await schedule({ dueDate: date('17'), accountId: foreign.id });
    const [payment] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: foreign.id,
        amount: 64,
        time: noon('17'),
        transactionType: TRANSACTION_TYPES.income,
      }),
      raw: true,
    });
    await helpers.linkTransactionsToSubscription({ id: laterSalary.id, transactionIds: [payment.id], raw: true });

    const args = { planId, periodId: next.id, scope: 'incoming', limit: 1, raw: true } as const;
    const first = await helpers.getBudgetPeriodTransactions(args);
    expect(first).toMatchObject({
      total: 2,
      transactions: [],
      paymentRows: [{ estimate: { subscriptionId: boundary.id } }],
    });
    const second = await helpers.getBudgetPeriodTransactions({ ...args, offset: 1 });
    expect(second).toMatchObject({
      total: 2,
      transactions: [{ id: payment.id, currencyCode: 'INR', amount: 64 }],
      paymentRows: [{ transactionId: payment.id }],
    });
    expect(second.activity[payment.id]).toBe(second.transactions[0]!.refAmount);
    expect(second.activity[payment.id]).not.toBe(64);
  });

  it('keeps a boundary receipt on its local day and history actual-only after schedule changes', async () => {
    const { past, current, view, schedule, transaction, line, assign } = await setup({
      timezone: 'America/Los_Angeles',
    });
    const { id: lineId } = await line({ name: 'Rent' });
    await assign({ lineId, amount: 125 });
    const salary = await schedule({ dueDate: current.startDate });
    const paid = await transaction({ amount: 920, time: `${current.startDate}T02:00:00Z` });
    const history = (await view({ periodId: past.id })).pool;
    expect(history).toMatchObject({
      flow: { income: 920 },
      expectedRecurringIncome: null,
      committedLater: 125,
      readyToAssign: 795,
    });
    expect((await view()).pool).toMatchObject({
      expectedRecurringIncome: 1000,
      flow: { income: 0 },
      readyToAssign: 1795,
    });

    const { periods } = await helpers.getSubscriptionById({ id: salary.id, raw: true });
    await helpers.markSubscriptionPeriodPaid({
      id: salary.id,
      periodId: periods[0]!.id,
      transactionId: paid.id,
      raw: true,
    });
    expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 0, flow: { income: 0 }, readyToAssign: 795 });
    await helpers.updateSubscription({ id: salary.id, expectedAmount: 1500, raw: true });
    expect((await view({ periodId: past.id })).pool).toEqual(history);
    await helpers.deleteSubscription({ id: salary.id, raw: true });
    expect((await view({ periodId: past.id })).pool).toEqual(history);
  });
});
