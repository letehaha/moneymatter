import {
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_TYPES,
  SUBSCRIPTION_WEEKEND_SHIFTS,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import type { CreateBudgetPlanPayload, RecordId } from '@bt/shared/types';
import { describe, expect, it, jest } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { startOfDay } from 'date-fns';

const setup = async ({ settings = {} }: { settings?: Partial<CreateBudgetPlanPayload> } = {}) => {
  await helpers.patchUserSettings({ patch: { timezone: 'UTC' } });
  const account = await helpers.createAccount({
    payload: helpers.buildAccountPayload({ initialBalance: 0 }),
    raw: true,
  });
  const { plan } = await helpers.createBudgetPlan({
    payload: {
      poolEnabled: true,
      epochDate: helpers.budgetPeriodStart({ monthsAgo: 1 }),
      ...settings,
      accountIds: [account.id],
    },
    raw: true,
  });
  const planId = plan.id;
  const periods = await helpers.listBudgetPlanPeriods({ planId, raw: true });
  const index = periods.findIndex((period) => period.isCurrent);
  const current = periods[index]!;
  const next = periods[index + 1]!;
  const past = periods[index - 1]!;
  const view = ({ periodId = current.id }: { periodId?: string } = {}) =>
    helpers.getBudgetPlanPeriodView({ planId, periodId, raw: true });
  const income = ({
    dueDate,
    ...overrides
  }: Partial<Parameters<typeof helpers.createSubscription>[0]> & { dueDate: string }) =>
    helpers.createSubscription({
      name: 'Fictional salary',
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
  const receipt = async ({
    amount,
    time,
    categoryId = global.DEFAULT_CATEGORY_ID,
    note,
    isPlanned,
  }: {
    amount: number;
    time: string;
    categoryId?: RecordId;
    note?: string;
    isPlanned?: boolean;
  }) => {
    const [transaction] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        transactionType: TRANSACTION_TYPES.income,
        amount,
        time,
        categoryId,
        note,
        isPlanned,
      }),
      raw: true,
    });
    return transaction;
  };

  return { account, plan, planId, current, next, past, view, income, receipt };
};

describe('Expected recurring income in the budget pool', () => {
  it('defaults to actual-only, saves changes, and only applies while pooling', async () => {
    const { plan, planId, current, next, view, income } = await setup({ settings: { carryPolicy: 'floor' } });
    await income({ dueDate: current.startDate });
    const actualOnly = (await view()).pool;
    expect(plan.includeExpectedRecurringIncome).toBe(false);
    expect(actualOnly).toMatchObject({ expectedRecurringIncome: null, readyToAssign: 0 });
    expect((await view()).upcoming).toEqual({ income: 1000, expense: 0 });

    const patch = (payload: Record<string, unknown>) => helpers.updateBudgetPlan({ planId, payload, raw: true });
    await patch({ includeExpectedRecurringIncome: true });
    expect((await helpers.getBudgetPlan({ planId, raw: true })).plan.includeExpectedRecurringIncome).toBe(true);
    expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 1000, readyToAssign: 1000 });
    await patch({ poolEnabled: false });
    expect(await view()).toMatchObject({ pool: null, upcoming: { income: 1000, expense: 0 } });
    await patch({ poolEnabled: true, includeExpectedRecurringIncome: false });
    expect((await view()).pool).toEqual(actualOnly);

    const category = await helpers.addCustomCategory({ name: 'Rent', color: '#222222', raw: true });
    const line = await helpers.createBudgetPlanLine({
      planId,
      payload: { name: 'Rent', categoryIds: [category.id] },
      raw: true,
    });
    await patch({ includeExpectedRecurringIncome: true });
    for (const [periodId, amount] of [
      [current.id, 750],
      [next.id, 600],
    ] as const) {
      await helpers.setBudgetAssignment({
        planId,
        periodId,
        lineId: line.id,
        payload: { scope: 'this_period', amount },
        raw: true,
      });
    }
    expect((await view()).pool).toMatchObject({ readyToAssign: 250, committedLater: 0 });
    expect((await view({ periodId: next.id })).pool).toMatchObject({
      readyToAssign: 650,
      expectedRecurringIncome: 1000,
      balance: { cash: 0, drift: 0, expectedRecurringIncome: 2000 },
      flow: { leftOver: 250, income: 0 },
    });
  });

  it('totals unpaid recurring expenses and income due in the viewed period', async () => {
    await helpers.atBudgetMonthsAgo({
      monthsAgo: 0,
      at: '12T12:00:00.000Z',
      fn: async () => {
        const { account, planId, current, past, next, view, income, receipt } = await setup({
          settings: { includeExpectedRecurringIncome: true },
        });
        const dueDate = `${current.startDate.slice(0, 8)}05`;
        const category = await helpers.addCustomCategory({ name: 'Household bills', color: '#222222', raw: true });
        await helpers.createBudgetPlanLine({
          planId,
          payload: { name: 'Household bills', categoryIds: [category.id] },
          raw: true,
        });
        const [bill, lineIncome] = await Promise.all([
          income({ name: 'Overdue bill', dueDate, transactionType: TRANSACTION_TYPES.expense, expectedAmount: 150 }),
          income({ name: 'Freelance', dueDate, categoryId: category.id, expectedAmount: 1000 }),
          income({
            name: 'Accountless income',
            dueDate: `${current.startDate.slice(0, 8)}15`,
            accountId: null,
            categoryId: category.id,
            expectedAmount: 60,
          }),
          income({
            name: 'Categorised bill',
            dueDate,
            transactionType: TRANSACTION_TYPES.expense,
            expectedAmount: 30,
            accountId: null,
            categoryId: category.id,
          }),
          income({ name: 'Outside bill', dueDate, transactionType: TRANSACTION_TYPES.expense, accountId: null }),
          income({ dueDate, expectedAmount: 500 }),
          income({ dueDate: next.startDate, expectedAmount: 200 }),
        ]);
        expect(await view()).toMatchObject({
          upcoming: { income: 1560, expense: 180 },
          pool: { readyToAssign: 500, expectedRecurringIncome: 500 },
        });
        const scheduled = await helpers.getBudgetPlanScheduled({ planId, periodId: current.id, raw: true });
        expect(scheduled.items).toContainEqual(expect.objectContaining({ name: 'Accountless income', amount: 60 }));
        expect((await view({ periodId: past.id })).upcoming).toEqual({ income: 0, expense: 0 });

        const [payment] = await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 140,
            time: `${dueDate}T12:00:00Z`,
          }),
          raw: true,
        });
        await helpers.linkTransactionsToSubscription({ id: bill.id, transactionIds: [payment!.id], raw: true });
        const beforeReceipt = (await view()).pool;
        expect(beforeReceipt?.readyToAssign).toBe(360);
        const paidIncome = await receipt({ amount: 1000, categoryId: category.id, time: `${dueDate}T12:00:00Z` });
        await helpers.linkTransactionsToSubscription({ id: lineIncome.id, transactionIds: [paidIncome.id], raw: true });
        expect(await view()).toMatchObject({
          upcoming: { income: 560, expense: 30 },
          pool: { readyToAssign: beforeReceipt?.readyToAssign, expectedRecurringIncome: 500 },
          lines: [{ activity: 1000 }],
        });
      },
    });
  });

  it('replaces both estimates with the actual amounts and keeps cash reconciled', async () => {
    await helpers.atBudgetMonthsAgo({
      monthsAgo: 0,
      fn: async () => {
        const { plan, planId, current, view, income, receipt } = await setup({
          settings: { includeExpectedRecurringIncome: true },
        });
        expect(plan.includeExpectedRecurringIncome).toBe(true);
        const date = (day: string) => `${current.startDate.slice(0, 8)}${day}`;
        const first = await income({
          dueDate: date('03'),
          expectedAmount: 5000,
          matchingRules: { rules: [{ field: 'note', operator: 'contains_any', value: ['Fictional employer A'] }] },
        });
        const second = await income({ dueDate: date('10'), expectedAmount: 4000 });
        const category = await helpers.addCustomCategory({ name: 'Living expenses', color: '#222222', raw: true });
        const line = await helpers.createBudgetPlanLine({
          planId,
          payload: { name: 'Living expenses', categoryIds: [category.id] },
          raw: true,
        });
        await helpers.setBudgetAssignment({
          planId,
          periodId: current.id,
          lineId: line.id,
          payload: { scope: 'this_period', amount: 8000 },
          raw: true,
        });

        const expectPool = async ({
          actual,
          expected,
          remainder,
        }: {
          actual: number;
          expected: number;
          remainder: number;
        }) => {
          const result = await view();
          expect(result.upcoming.income).toBe(expected);
          expect(result.pool).toMatchObject({
            readyToAssign: remainder,
            expectedRecurringIncome: expected,
            flow: { income: actual },
            balance: { cash: actual, inLines: 8000, drift: 0 },
          });
        };
        await expectPool({ actual: 0, expected: 9000, remainder: 1000 });

        await receipt({ amount: 4900, time: `${date('03')}T12:00:00Z`, note: 'Fictional employer A' });
        await expectPool({ actual: 4900, expected: 4000, remainder: 900 });
        expect((await helpers.getSubscriptionById({ id: first.id, raw: true })).expectedAmount).toBe(5000);

        const planned = await receipt({ amount: 4000, time: `${date('20')}T12:00:00Z`, isPlanned: true });
        await helpers.linkTransactionsToSubscription({ id: second.id, transactionIds: [planned.id], raw: true });
        await expectPool({ actual: 4900, expected: 4000, remainder: 900 });

        const real = await receipt({ amount: 4100, time: `${date('10')}T12:00:00Z` });
        await expectPool({ actual: 9000, expected: 4000, remainder: 5000 });
        await helpers.linkTransactionsToSubscription({ id: second.id, transactionIds: [real.id], raw: true });
        await expectPool({ actual: 9000, expected: 0, remainder: 1000 });
        const repeated = await helpers.linkTransactionsToSubscription({ id: second.id, transactionIds: [real.id] });
        expect(repeated.statusCode).toBe(409);
        await expectPool({ actual: 9000, expected: 0, remainder: 1000 });
      },
    });
  });

  it('projects closing cash without counting recurring bills twice when covered by an assignment', async () => {
    await helpers.atBudgetMonthsAgo({
      monthsAgo: 0,
      at: '12T12:00:00.000Z',
      fn: async () => {
        const { account, planId, current, past, view, income, receipt } = await setup();
        const date = (day: string) => `${current.startDate.slice(0, 8)}${day}`;
        const category = await helpers.addCustomCategory({ name: 'Household bills', color: '#222222', raw: true });
        const line = await helpers.createBudgetPlanLine({
          planId,
          payload: { name: 'Household bills', categoryIds: [category.id] },
          raw: true,
        });
        await receipt({ amount: 500, time: `${past.startDate}T12:00:00Z` });
        await receipt({ amount: 1000, time: `${date('03')}T12:00:00Z` });
        await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId: account.id,
            categoryId: category.id,
            transactionType: TRANSACTION_TYPES.expense,
            amount: 50,
            time: `${date('04')}T12:00:00Z`,
          }),
          raw: true,
        });
        await income({ dueDate: date('25'), expectedAmount: 500 });
        await income({
          name: 'Electricity bill',
          dueDate: date('20'),
          categoryId: category.id,
          transactionType: TRANSACTION_TYPES.expense,
          expectedAmount: 150,
        });
        const overdue = await income({
          name: 'Unpaid rent',
          dueDate: past.startDate,
          endDate: past.startDate,
          maxOccurrences: 1,
          transactionType: TRANSACTION_TYPES.expense,
          expectedAmount: 100,
        });
        await helpers.setBudgetAssignment({
          planId,
          periodId: current.id,
          lineId: line.id,
          payload: { scope: 'this_period', amount: 250 },
          raw: true,
        });

        expect(await view()).toMatchObject({
          upcoming: { income: 500, expense: 250 },
          cashForecast: { openingBalance: 500, income: 1500, spending: 350, otherMovements: 0, closingBalance: 1650 },
        });

        const [rentPayment] = await helpers.createTransaction({
          payload: helpers.buildTransactionPayload({
            accountId: account.id,
            amount: 100,
            time: `${past.startDate}T12:00:00Z`,
          }),
          raw: true,
        });
        await helpers.linkTransactionsToSubscription({ id: overdue.id, transactionIds: [rentPayment.id], raw: true });
        expect(await view()).toMatchObject({
          upcoming: { income: 500, expense: 150 },
          cashForecast: { openingBalance: 400, closingBalance: 1650 },
        });
      },
    });
  });

  it('uses the linked planned amount on its due date until a real receipt replaces it', async () => {
    await helpers.atBudgetMonthsAgo({
      monthsAgo: 0,
      at: '12T12:00:00.000Z',
      fn: async () => {
        const { planId, current, income, receipt, view } = await setup({
          settings: { includeExpectedRecurringIncome: true },
        });
        const dueDate = `${current.startDate.slice(0, 8)}12`;
        const payment = await income({
          type: SUBSCRIPTION_TYPES.bill,
          dueDate,
          expectedAmount: 2400,
        });
        const before = (await view()).pool;
        expect(before).toMatchObject({
          expectedRecurringIncome: 2400,
          readyToAssign: 2400,
          flow: { income: 0 },
          balance: { cash: 0 },
        });

        const time = `${dueDate}T12:00:00Z`;
        const planned = await receipt({ amount: 2300, time, isPlanned: true });
        await helpers.linkTransactionsToSubscription({ id: payment.id, transactionIds: [planned.id], raw: true });
        expect(await view()).toMatchObject({
          upcoming: { income: 2300 },
          pool: { expectedRecurringIncome: 2300, readyToAssign: 2300, flow: { income: 0 } },
        });
        const scheduled = await helpers.getBudgetPlanScheduled({ planId, periodId: current.id, raw: true });
        expect(scheduled.items).toMatchObject([{ id: planned.id, source: 'planned', amount: 2300 }]);

        const received = await receipt({ amount: 2435, time });
        await helpers.linkTransactionsToSubscription({ id: payment.id, transactionIds: [received.id], raw: true });
        expect((await view()).pool).toMatchObject({
          expectedRecurringIncome: 0,
          readyToAssign: 2435,
          flow: { income: 2435 },
          balance: { cash: 2435, drift: 0 },
        });
      },
    });
  });

  it('filters schedules by eligibility and honors weekly intervals and an occurrence cap in a 14-day period', async () => {
    await helpers.atBudgetMonthsAgo({
      monthsAgo: 0,
      at: '12T12:00:00.000Z',
      fn: async () => {
        const start = helpers.budgetPeriodStart();
        const { planId, account, current, next, income, view } = await setup({
          settings: {
            cadence: 'days',
            intervalN: 14,
            anchorDate: start,
            epochDate: start,
            includeExpectedRecurringIncome: true,
          },
        });
        const outside = await helpers.createAccount({ raw: true });
        const excluded = await helpers.createAccount({ raw: true });
        await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id, excluded.id], raw: true });
        await helpers.updateAccount({ id: excluded.id, payload: { excludeFromStats: true }, raw: true });
        const date = (day: string) => `${start.slice(0, 8)}${day}`;
        const [weekly, inactive] = await Promise.all([
          income({ dueDate: date('03'), frequency: SUBSCRIPTION_FREQUENCIES.weekly, maxOccurrences: 2 }),
          income({ dueDate: date('06') }),
          income({ dueDate: date('07'), accountId: excluded.id }),
          income({ dueDate: date('07'), accountId: outside.id }),
          income({ dueDate: date('08'), accountId: null }),
          income({ dueDate: date('08'), transactionType: TRANSACTION_TYPES.expense }),
          income({ dueDate: date('09'), endDate: date('08'), startDate: date('01') }),
          income({ dueDate: current.endDate, expectedAmount: 250 }),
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
      },
    });
  });

  it.each([
    {
      now: '2026-05-10',
      dueDate: '2026-05-16',
      anchorDay: 16,
      secondAnchorDay: 31,
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.after,
      nextIncome: 3000,
    },
    {
      now: '2026-10-10',
      dueDate: '2026-11-01',
      anchorDay: 1,
      secondAnchorDay: 15,
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
      nextIncome: 1000,
    },
  ])(
    'forecasts semi-monthly income when a weekend shift moves payday $weekendShift the month boundary',
    async ({ now, dueDate, anchorDay, secondAnchorDay, weekendShift, nextIncome }) => {
      jest.useFakeTimers({
        now: new Date(`${now}T12:00:00.000Z`),
        doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick', 'performance'],
      });

      try {
        const { next, income, view } = await setup({ settings: { includeExpectedRecurringIncome: true } });
        await income({
          dueDate,
          frequency: SUBSCRIPTION_FREQUENCIES.semiMonthly,
          anchorDay,
          secondAnchorDay,
          weekendShift,
        });

        expect((await view()).pool).toMatchObject({ expectedRecurringIncome: 1000, readyToAssign: 1000 });
        expect((await view({ periodId: next.id })).pool).toMatchObject({
          expectedRecurringIncome: nextIncome,
          readyToAssign: 1000 + nextIncome,
        });
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('converts a foreign salary at the plan currency rate', async () => {
    await helpers.seedUsdExchangeRates({
      date: startOfDay(new Date()),
      ratesPerUsd: { AED: helpers.AED_PER_USD, INR: helpers.INR_PER_USD_AFTER },
    });
    await helpers.addUserCurrencies({ currencyCodes: ['INR'] });
    const { current, income, view } = await setup({ settings: { includeExpectedRecurringIncome: true } });
    await income({ dueDate: current.startDate, expectedAmount: 64, expectedCurrencyCode: 'INR' });

    expect((await view()).pool).toMatchObject({
      expectedRecurringIncome: 64 * helpers.INR_TO_AED_AFTER,
      readyToAssign: 64 * helpers.INR_TO_AED_AFTER,
    });
  });

  it('counts a linked OFX receipt once when the file is imported again', async () => {
    const { account, current, income, view } = await setup({ settings: { includeExpectedRecurringIncome: true } });
    const salary = await income({ dueDate: current.startDate });
    const currency = global.BASE_CURRENCY.code;
    const timestamp = current.startDate.replaceAll('-', '') + '120000';
    const file = Buffer.from(
      helpers
        .loadOfxFixture({ filename: 'bank-v2.ofx' })
        .toString()
        .replace('<CURDEF>EUR', `<CURDEF>${currency}`)
        .replaceAll('20260803103000', timestamp)
        .replace('<TRNAMT>0.123456', '<TRNAMT>950.00'),
    );
    const importReceipt = async () => {
      const { response } = await helpers.uploadOfx({ file });
      const sourceKey = response!.result.accounts[0]!.sourceAccountKey;
      const { jobId } = await helpers.executeOfx({
        payload: {
          uploadId: response!.uploadId,
          accountMapping: { [sourceKey]: { action: 'link-existing', accountId: account.id } },
          recalculateBalance: true,
        },
        raw: true,
      });
      const result = await helpers.waitForOfxImportCompletion({ jobId });
      helpers.expectOfxCompleted(result);
      return result.summary;
    };
    expect(await importReceipt()).toMatchObject({ transactionsImported: 1 });
    const [transaction] = await helpers.getTransactions({ accountIds: [account.id], raw: true });
    await helpers.linkTransactionsToSubscription({ id: salary.id, transactionIds: [transaction!.id], raw: true });
    const afterReceipt = (await view()).pool;
    expect(afterReceipt).toMatchObject({
      readyToAssign: 950,
      expectedRecurringIncome: 0,
      flow: { income: 950 },
    });
    expect(await importReceipt()).toMatchObject({ transactionsImported: 0, duplicatesSkipped: 1 });
    expect((await view()).pool).toEqual(afterReceipt);
  });

  it('keeps a boundary receipt on its local transaction date and history actual-only after schedule changes', async () => {
    await helpers.atBudgetMonthsAgo({
      monthsAgo: 0,
      fn: async () => {
        const { planId, past, current, view, income, receipt } = await setup();
        await helpers.patchUserSettings({ patch: { timezone: 'America/Los_Angeles' } });
        const category = await helpers.addCustomCategory({ name: 'Rent', color: '#222222', raw: true });
        const line = await helpers.createBudgetPlanLine({
          planId,
          payload: { name: 'Rent', categoryIds: [category.id] },
          raw: true,
        });
        await helpers.setBudgetAssignment({
          planId,
          periodId: current.id,
          lineId: line.id,
          payload: { scope: 'this_period', amount: 125 },
          raw: true,
        });
        const salary = await income({ dueDate: current.startDate });
        const real = await receipt({ amount: 920, time: `${current.startDate}T02:00:00Z` });
        const history = await view({ periodId: past.id });
        expect(history.pool).toMatchObject({
          flow: { income: 920 },
          expectedRecurringIncome: null,
          committedLater: 125,
          readyToAssign: 795,
        });

        await helpers.updateBudgetPlan({ planId, payload: { includeExpectedRecurringIncome: true }, raw: true });
        expect((await view()).pool).toMatchObject({
          expectedRecurringIncome: 1000,
          flow: { income: 0 },
          readyToAssign: 1795,
        });
        const { periods } = await helpers.getSubscriptionById({ id: salary.id, raw: true });
        await helpers.markSubscriptionPeriodPaid({
          id: salary.id,
          periodId: periods[0]!.id,
          transactionId: real.id,
          raw: true,
        });
        expect((await view()).pool).toMatchObject({
          expectedRecurringIncome: 0,
          flow: { income: 0 },
          readyToAssign: 795,
        });

        await helpers.updateSubscription({ id: salary.id, expectedAmount: 1500, raw: true });
        expect((await view({ periodId: past.id })).pool).toEqual(history.pool);
        await helpers.deleteSubscription({ id: salary.id, raw: true });
        expect((await view({ periodId: past.id })).pool).toEqual(history.pool);
      },
    });
  });
});
