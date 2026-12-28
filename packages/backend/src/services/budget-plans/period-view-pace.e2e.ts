import { type RecordId, SUBSCRIPTION_FREQUENCIES, TRANSACTION_TYPES } from '@bt/shared/types';
import { toUtcDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import { addUtcDays } from '@services/budget-plans/date-ranges';
import * as helpers from '@tests/helpers';

type Period = { id: string; startDate: string; endDate: string };

const DAY_MS = 86_400_000;

const daysBetween = ({ from, until }: { from: string; until: string }) =>
  Math.round((Date.parse(`${until}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / DAY_MS);

const elapsedPercent = ({ period }: { period: Period }) => {
  const totalDays = daysBetween({ from: period.startDate, until: period.endDate });
  const today = toUtcDateString(new Date());
  const day = Math.min(totalDays, Math.max(0, daysBetween({ from: period.startDate, until: today }) + 1));
  return (day / totalDays) * 100;
};

const setup = async ({ currencyCode = global.BASE_CURRENCY.code }: { currencyCode?: string } = {}) => {
  const account = await helpers.createAccount({ payload: helpers.buildAccountPayload({ currencyCode }), raw: true });
  const { plan } = await helpers.createBudgetPlan({
    payload: { accountIds: [account.id], epochDate: helpers.budgetPeriodStart({ monthsAgo: 3 }) },
    raw: true,
  });
  const periods = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });
  const currentIndex = periods.findIndex((period) => period.isCurrent);

  const addLine = async ({ name, sortOrder, activeFrom }: { name: string; sortOrder: number; activeFrom: string }) => {
    const category = await helpers.addCustomCategory({ name, color: '#111111', raw: true });
    const line = await helpers.createBudgetPlanLine({
      planId: plan.id,
      payload: { name, categoryIds: [category.id], sortOrder, activeFrom },
      raw: true,
    });
    return { category, line };
  };

  const fund = ({ lineId, period, amount }: { lineId: string; period: Period; amount: number }) =>
    helpers.setBudgetAssignment({
      planId: plan.id,
      periodId: period.id,
      lineId,
      payload: { scope: 'from_here', amount },
      raw: true,
    });

  return {
    account,
    planId: plan.id,
    periods,
    prior: periods.slice(0, currentIndex),
    current: periods[currentIndex]!,
    addLine,
    fund,
  };
};

const paceOf = async ({ planId, period, lineId }: { planId: string; period: Period; lineId: string }) => {
  const view = await helpers.getBudgetPlanPeriodView({ planId, periodId: period.id, raw: true });
  return view.lines.find((line) => line.lineId === lineId)!.pace;
};

const spendOnFirstDay = ({
  accountId,
  categoryId,
  period,
  amount = 100,
}: {
  accountId: RecordId;
  categoryId: RecordId;
  period: Period;
  amount?: number;
}) =>
  helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({
        accountId,
        categoryId,
        amount,
        transactionType: TRANSACTION_TYPES.expense,
      }),
      time: new Date(Date.parse(`${period.startDate}T12:00:00.000Z`)).toISOString(),
    },
    raw: true,
  });

describe('Budget plan period view: line pace', () => {
  it('uses history when the line spent everything on the first day of its last three periods', async () => {
    const { account, planId, periods, prior, current, addLine, fund } = await setup();
    const { category, line } = await addLine({ name: 'Food', sortOrder: 0, activeFrom: periods[0]!.startDate });
    await fund({ lineId: line.id, period: periods[0]!, amount: 1000 });

    expect(prior).toHaveLength(3);
    for (const period of prior) {
      await spendOnFirstDay({ accountId: account.id, categoryId: category.id, period });
    }

    expect(await paceOf({ planId, period: current, lineId: line.id })).toEqual({
      basis: 'history',
      expectedPercent: 100,
    });
  });

  it('reads the history of a KWD plan at 3 decimals, where fils-sized spending still counts', async () => {
    const pace = await helpers.asNewUserWithBaseCurrency({
      currencyCode: 'KWD',
      fn: async () => {
        const { account, planId, periods, prior, current, addLine, fund } = await setup({ currencyCode: 'KWD' });
        const { category, line } = await addLine({ name: 'Snacks', sortOrder: 0, activeFrom: periods[0]!.startDate });
        await fund({ lineId: line.id, period: periods[0]!, amount: 1 });
        for (const period of prior.slice(-2)) {
          await spendOnFirstDay({ accountId: account.id, categoryId: category.id, period, amount: 0.004 });
        }
        return paceOf({ planId, period: current, lineId: line.id });
      },
    });

    // At 2 decimals 0.004 is no spend at all, which would fall back to time elapsed.
    expect(pace).toEqual({ basis: 'history', expectedPercent: 100 });
  });

  it('falls back to time elapsed with no history and no recurring payments, and follows the schedule of a new line: skipped payments and ones excluded from stats left out, moved ones on their real day', async () => {
    const { account, planId, periods: planPeriods, current, addLine, fund } = await setup();
    const { category, line } = await addLine({ name: 'Gym', sortOrder: 0, activeFrom: current.startDate });
    await fund({ lineId: line.id, period: current, amount: 100 });
    const elapsed = elapsedPercent({ period: current });

    const { line: books } = await addLine({ name: 'Books', sortOrder: 1, activeFrom: planPeriods[0]!.startDate });
    await fund({ lineId: books.id, period: current, amount: 50 });
    const booksPace = await paceOf({ planId, period: current, lineId: books.id });
    expect(booksPace?.basis).toBe('even');
    expect(Math.abs(booksPace!.expectedPercent - elapsed)).toBeLessThanOrEqual(0.01);

    const subscribe = ({
      name,
      dueDate = current.startDate,
      frequency = SUBSCRIPTION_FREQUENCIES.monthly,
    }: {
      name: string;
      dueDate?: string;
      frequency?: SUBSCRIPTION_FREQUENCIES;
    }) =>
      helpers.createSubscription({
        name,
        frequency,
        startDate: current.startDate,
        dueDate,
        accountId: account.id,
        categoryId: category.id,
        expectedAmount: 20,
        expectedCurrencyCode: global.BASE_CURRENCY_CODE,
        raw: true,
      });
    const moveOpen = async ({ id, dueDate }: { id: string; dueDate: string }) => {
      const open = await helpers.getOpenSubscriptionPeriod({ id });
      await helpers.moveSubscriptionPeriod({ id, periodId: open.id, dueDate, raw: true });
    };
    const expectPace = async ({ basis, percent }: { basis: string; percent: number }) => {
      const pace = await paceOf({ planId, period: current, lineId: line.id });
      expect(pace?.basis).toBe(basis);
      expect(Math.abs(pace!.expectedPercent - percent)).toBeLessThanOrEqual(0.01);
    };

    const skipped = await subscribe({ name: 'Pool' });
    const { periods } = await helpers.getSubscriptionPeriods({ id: skipped.id, raw: true });
    const due = periods.find((period) => period.dueDate === current.startDate)!;
    await helpers.skipSubscriptionPeriod({ id: skipped.id, periodId: due.id, raw: true });
    await expectPace({ basis: 'even', percent: elapsed });

    const gym = await subscribe({ name: 'Gym' });
    await expectPace({ basis: 'schedule', percent: 20 + 0.8 * elapsed });

    // Due well into the next period, paid today instead.
    const early = await subscribe({ name: 'Sauna', dueDate: addUtcDays({ date: current.endDate, days: 10 }) });
    await moveOpen({ id: early.id, dueDate: toUtcDateString(new Date()) });
    await expectPace({ basis: 'schedule', percent: 40 + 0.6 * elapsed });

    // Due today, postponed to the next period.
    const postponed = await subscribe({
      name: 'Coach',
      dueDate: toUtcDateString(new Date()),
      frequency: SUBSCRIPTION_FREQUENCIES.quarterly,
    });
    await moveOpen({ id: postponed.id, dueDate: addUtcDays({ date: current.endDate, days: 3 }) });
    await expectPace({ basis: 'schedule', percent: 40 + 0.6 * elapsed });

    const [payment] = await spendOnFirstDay({
      accountId: account.id,
      categoryId: category.id,
      period: current,
      amount: 20,
    });
    const { id: periodId } = await helpers.getOpenSubscriptionPeriod({ id: gym.id });
    await helpers.markSubscriptionPeriodPaid({ id: gym.id, periodId, transactionId: payment!.id, raw: true });
    await expectPace({ basis: 'schedule', percent: 40 + 0.6 * elapsed });

    await helpers.updateTransaction({ id: payment!.id, payload: { excludeFromStats: true }, raw: true });
    await expectPace({ basis: 'schedule', percent: 20 + 0.8 * elapsed });

    // A planned payment linked to the bill settles no period.
    const today = toUtcDateString(new Date());
    const yoga = await subscribe({ name: 'Yoga', dueDate: today });
    const [planned] = await helpers.createPlannedTransaction({
      payload: {
        accountId: account.id,
        categoryId: category.id,
        amount: 20,
        transactionType: TRANSACTION_TYPES.expense,
        time: `${today}T12:00:00.000Z`,
      },
      raw: true,
    });
    await helpers.linkTransactionsToSubscription({ id: yoga.id, transactionIds: [planned.id], raw: true });
    await expectPace({ basis: 'schedule', percent: 40 + 0.6 * elapsed });

    await helpers.updateTransaction({ id: planned.id, payload: { excludeFromStats: true }, raw: true });
    await expectPace({ basis: 'schedule', percent: 20 + 0.8 * elapsed });
  });

  it('falls back to time elapsed when only one prior period had spending', async () => {
    const { account, planId, periods, prior, current, addLine, fund } = await setup();
    const { category, line } = await addLine({ name: 'Hobby', sortOrder: 0, activeFrom: periods[0]!.startDate });
    await fund({ lineId: line.id, period: periods[0]!, amount: 1000 });
    await spendOnFirstDay({ accountId: account.id, categoryId: category.id, period: prior.at(-1)! });

    const pace = await paceOf({ planId, period: current, lineId: line.id });

    expect(pace?.basis).toBe('even');
    expect(Math.abs(pace!.expectedPercent - elapsedPercent({ period: current }))).toBeLessThanOrEqual(0.01);
  });

  it('prefers history over a matching recurring payment', async () => {
    const { account, planId, periods, prior, current, addLine, fund } = await setup();
    const { category, line } = await addLine({ name: 'Streaming', sortOrder: 0, activeFrom: periods[0]!.startDate });
    await fund({ lineId: line.id, period: periods[0]!, amount: 1000 });
    for (const period of prior.slice(-2)) {
      await spendOnFirstDay({ accountId: account.id, categoryId: category.id, period });
    }
    await helpers.createSubscription({
      name: 'Streaming',
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      startDate: current.startDate,
      dueDate: current.startDate,
      accountId: account.id,
      categoryId: category.id,
      expectedAmount: 20,
      expectedCurrencyCode: global.BASE_CURRENCY_CODE,
      raw: true,
    });

    expect(await paceOf({ planId, period: current, lineId: line.id })).toEqual({
      basis: 'history',
      expectedPercent: 100,
    });
  });

  it('gives no pace in a past period, even to a funded line', async () => {
    const { planId, periods, prior, addLine, fund } = await setup();
    const { line } = await addLine({ name: 'Books', sortOrder: 0, activeFrom: periods[0]!.startDate });
    await fund({ lineId: line.id, period: periods[0]!, amount: 50 });

    const view = await helpers.getBudgetPlanPeriodView({ planId, periodId: prior.at(-1)!.id, raw: true });

    expect(view.lines.length).toBeGreaterThan(0);
    expect(view.lines.every((entry) => entry.pace === null)).toBe(true);
  });

  it('gives no pace to a line whose overspending is covered automatically', async () => {
    const { account, planId, periods, current, addLine, fund } = await setup();
    const { category, line } = await addLine({ name: 'Travel', sortOrder: 0, activeFrom: periods[0]!.startDate });
    await fund({ lineId: line.id, period: current, amount: 50 });
    await spendOnFirstDay({ accountId: account.id, categoryId: category.id, period: current, amount: 80 });

    expect(await paceOf({ planId, period: current, lineId: line.id })).not.toBeNull();

    await helpers.setBudgetAssignment({
      planId,
      periodId: current.id,
      lineId: line.id,
      payload: { scope: 'from_here', autoCover: true },
      raw: true,
    });

    expect(await paceOf({ planId, period: current, lineId: line.id })).toBeNull();
  });

  it('gives no pace to an unfunded line in the current period', async () => {
    const { planId, periods, current, addLine, fund } = await setup();
    const funded = await addLine({ name: 'Books', sortOrder: 0, activeFrom: periods[0]!.startDate });
    const unfunded = await addLine({ name: 'Travel', sortOrder: 1, activeFrom: periods[0]!.startDate });
    await fund({ lineId: funded.line.id, period: current, amount: 50 });

    expect(await paceOf({ planId, period: current, lineId: funded.line.id })).not.toBeNull();
    expect(await paceOf({ planId, period: current, lineId: unfunded.line.id })).toBeNull();
  });
});
