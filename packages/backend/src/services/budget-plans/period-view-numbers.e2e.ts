import { SUBSCRIPTION_FREQUENCIES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import type { Decimal, RecordId } from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import Transactions from '@models/transactions.model';
import * as helpers from '@tests/helpers';

type Period = { id: string; startDate: string; endDate: string };

/** An explicit UTC instant inside (or, with a negative offset, just before) a period. */
const at = ({ period, offsetMinutes = 720 }: { period: Period; offsetMinutes?: number }) =>
  new Date(Date.parse(`${period.startDate}T00:00:00.000Z`) + offsetMinutes * 60_000).toISOString();

const setup = async ({ monthsAgo = 2 }: { monthsAgo?: number } = {}) => {
  const account = await helpers.createAccount({ raw: true });
  const food = await helpers.addCustomCategory({ name: 'Food', color: '#111111', raw: true });
  const [groceries, transport] = await Promise.all([
    helpers.addCustomCategory({ name: 'Groceries', color: '#222222', parentId: food.id, raw: true }),
    helpers.addCustomCategory({ name: 'Transport', color: '#333333', raw: true }),
  ]);

  const { plan } = await helpers.createBudgetPlan({
    payload: { accountIds: [account.id], epochDate: helpers.budgetPeriodStart({ monthsAgo }) },
    raw: true,
  });
  const periods = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });
  const line = await helpers.createBudgetPlanLine({
    planId: plan.id,
    payload: { name: 'Food', categoryIds: [food.id], activeFrom: periods[0]!.startDate },
    raw: true,
  });

  return { account, food, groceries, transport, planId: plan.id, periods, line };
};

const view = async ({ planId, period, timezone }: { planId: string; period: Period; timezone?: string }) => {
  await helpers.patchUserSettings({ patch: { timezone: timezone ?? 'UTC' } });
  return helpers.getBudgetPlanPeriodView({ planId, periodId: period.id, raw: true });
};

interface TxParams {
  accountId: RecordId;
  categoryId: RecordId;
  amount: number;
  time: string;
  splits?: { categoryId: RecordId; amount: number }[];
}

const tx = ({ transactionType, splits, time, ...rest }: TxParams & { transactionType: TRANSACTION_TYPES }) =>
  helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({ ...rest, transactionType, ...(splits ? { splits } : {}) }),
      time,
    },
    raw: true,
  });

const expense = (params: TxParams) => tx({ ...params, transactionType: TRANSACTION_TYPES.expense });
const income = (params: TxParams) => tx({ ...params, transactionType: TRANSACTION_TYPES.income });

describe('Budget plan period view: activity attribution', () => {
  it('lands an expense in a child category on the parent line', async () => {
    const { planId, periods, groceries, account } = await setup();
    await expense({
      accountId: account.id,
      categoryId: groceries.id,
      amount: 100,
      time: at({ period: periods[0]! }),
    });

    const result = await view({ planId, period: periods[0]! });

    expect(result.lines[0]!.activity).toBe(-100);
    expect(result.unbudgeted).toEqual([]);
  });

  it('splits a partial split between the parent category and the split category', async () => {
    const { planId, periods, food, transport, account } = await setup();
    await helpers.createBudgetPlanLine({
      planId,
      payload: { name: 'Transport', categoryIds: [transport.id], sortOrder: 1, activeFrom: periods[0]!.startDate },
      raw: true,
    });

    await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: 100,
      time: at({ period: periods[0]! }),
      splits: [{ categoryId: transport.id, amount: 30 }],
    });

    const result = await view({ planId, period: periods[0]! });

    expect(result.lines.map((line) => [line.name, line.activity])).toEqual([
      ['Food', -70],
      ['Transport', -30],
    ]);
  });

  it('nets income in a line category against its spending', async () => {
    const { planId, periods, food, account } = await setup();
    await expense({ accountId: account.id, categoryId: food.id, amount: 100, time: at({ period: periods[0]! }) });
    await income({ accountId: account.id, categoryId: food.id, amount: 40, time: at({ period: periods[0]! }) });

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-60);
  });

  it('puts a transaction in the period its UTC instant falls into, not the neighbour', async () => {
    const { planId, periods, food, account } = await setup();

    await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: 10,
      time: at({ period: periods[1]!, offsetMinutes: -30 }),
    });
    await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: 20,
      time: at({ period: periods[1]!, offsetMinutes: 30 }),
    });

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-10);
    expect((await view({ planId, period: periods[1]! })).lines[0]!.activity).toBe(-20);
  });

  describe('stored timezone day boundaries', () => {
    const setupLocalFirstOfMonthExpense = async () => {
      const ctx = await setup();
      await expense({
        accountId: ctx.account.id,
        categoryId: ctx.food.id,
        amount: 10,
        time: new Date(`${ctx.periods[1]!.startDate}T02:22:00+03:00`).toISOString(),
      });
      return ctx;
    };

    it('counts an expense on the local 1st in the period starting that day', async () => {
      const { planId, periods } = await setupLocalFirstOfMonthExpense();
      const timezone = 'Europe/Istanbul';

      expect((await view({ planId, period: periods[1]!, timezone })).lines[0]!.activity).toBe(-10);
      expect((await view({ planId, period: periods[0]!, timezone })).lines[0]!.activity).toBe(0);
    });

    it('falls back to UTC days without a stored timezone', async () => {
      const { planId, periods } = await setupLocalFirstOfMonthExpense();

      expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-10);
      expect((await view({ planId, period: periods[1]! })).lines[0]!.activity).toBe(0);
    });

    it.each([{ timezone: 'Europe/Kyiv' }, { timezone: 'Asia/Calcutta' }])(
      'counts the local-1st expense in the later period for $timezone',
      async ({ timezone }) => {
        const { planId, periods } = await setupLocalFirstOfMonthExpense();

        expect((await view({ planId, period: periods[1]!, timezone })).lines[0]!.activity).toBe(-10);
        expect((await view({ planId, period: periods[0]!, timezone })).lines[0]!.activity).toBe(0);
      },
    );
  });

  it('returns uncovered negative spending as unbudgeted, rolled up to the root category', async () => {
    const { planId, periods, transport, account } = await setup();
    const fun = await helpers.addCustomCategory({ name: 'Fun', color: '#444444', raw: true });
    const games = await helpers.addCustomCategory({ name: 'Games', color: '#555555', parentId: fun.id, raw: true });

    await expense({ accountId: account.id, categoryId: transport.id, amount: 15, time: at({ period: periods[0]! }) });
    await expense({ accountId: account.id, categoryId: games.id, amount: 25, time: at({ period: periods[0]! }) });

    const result = await view({ planId, period: periods[0]! });

    expect(result.lines[0]!.activity).toBe(0);
    expect(result.unbudgeted.toSorted((a, b) => a.activity - b.activity)).toEqual([
      { categoryId: fun.id, activity: -25 },
      { categoryId: transport.id, activity: -15 },
    ]);
  });

  it('sums the header over several lines', async () => {
    const { planId, periods, food, transport, account, line } = await setup();
    const transportLine = await helpers.createBudgetPlanLine({
      planId,
      payload: { name: 'Transport', categoryIds: [transport.id], activeFrom: periods[0]!.startDate },
      raw: true,
    });

    await helpers.setBudgetAssignment({
      planId,
      periodId: periods[0]!.id,
      lineId: line.id,
      payload: { scope: 'from_here', amount: 12.34 },
      raw: true,
    });
    await helpers.setBudgetAssignment({
      planId,
      periodId: periods[0]!.id,
      lineId: transportLine.id,
      payload: { scope: 'from_here', amount: 50 },
      raw: true,
    });

    await expense({ accountId: account.id, categoryId: food.id, amount: 0.29, time: at({ period: periods[0]! }) });
    await expense({ accountId: account.id, categoryId: transport.id, amount: 30, time: at({ period: periods[0]! }) });

    const result = await view({ planId, period: periods[0]! });

    expect(result.lines.find((entry) => entry.name === 'Food')).toMatchObject({
      assigned: 12.34,
      activity: -0.29,
      available: 12.05,
    });
    expect(result.header).toEqual({
      totalAssigned: 62.34,
      totalActivity: -30.29,
      totalAvailable: 32.05,
      totalCarriedIn: 0,
    });
  });
});

describe('Budget plan period view: scope rules', () => {
  it('ignores a transfer between plan accounts and counts the loan-payment expense leg', async () => {
    const second = await helpers.createAccount({ payload: helpers.buildAccountPayload({ name: 'second' }), raw: true });
    const { planId, periods, food, account } = await setup();
    await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id, second.id], raw: true });

    await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 70,
          categoryId: food.id,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
          destinationAmount: 70,
          destinationAccountId: second.id,
        }),
        time: at({ period: periods[0]! }),
      },
      raw: true,
    });

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(0);

    const loan = await helpers.createLoan({
      payload: helpers.buildCreateLoanPayload({
        currencyCode: global.BASE_CURRENCY.code,
        initialBalance: 2_500,
        originalPrincipal: 2_500,
      }),
      raw: true,
    });
    const [loanPayment] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 500,
          categoryId: food.id,
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
          destinationAmount: 500,
          destinationAccountId: loan.id as RecordId,
        }),
        time: at({ period: periods[0]! }),
      },
      raw: true,
    });

    const period = periods[0]!;
    const installment = await helpers.createSubscription({
      name: 'Loan repayment',
      accountId: account.id,
      startDate: period.startDate,
      dueDate: period.startDate,
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      expectedAmount: 500,
      expectedCurrencyCode: global.BASE_CURRENCY.code,
      raw: true,
    });
    await helpers.linkTransactionsToSubscription({ id: installment.id, transactionIds: [loanPayment.id], raw: true });
    const result = await view({ planId, period });
    expect(result.lines[0]!.activity).toBe(-500);
    const { scheduledPayments } = await helpers.getBudgetPlanPeriodCashSummary({
      planId,
      periodId: period.id,
      raw: true,
    });
    expect(scheduledPayments.paid).toBe(500);
    const paid = await helpers.getBudgetPeriodTransactions({ planId, periodId: period.id, scope: 'paid', raw: true });
    expect(paid.transactions.map(({ id }) => id)).toEqual([loanPayment.id]);
  });

  it('ignores a counted transaction that carries no category', async () => {
    const { planId, periods, transport, account } = await setup();
    const loan = await helpers.createLoan({
      payload: helpers.buildCreateLoanPayload({
        currencyCode: global.BASE_CURRENCY.code,
        initialBalance: 2_500,
        originalPrincipal: 2_500,
      }),
      raw: true,
    });

    const [payment] = await helpers.createTransaction({
      payload: {
        ...helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 500,
          categoryId: undefined,
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
          destinationAmount: 500,
          destinationAccountId: loan.id as RecordId,
        }),
        time: at({ period: periods[0]! }),
      },
      raw: true,
    });
    // Saving files the payment under the default category; legacy rows and restored backups carry none.
    await Transactions.update({ categoryId: null }, { where: { id: payment.id } });
    await expense({ accountId: account.id, categoryId: transport.id, amount: 15, time: at({ period: periods[0]! }) });

    expect((await helpers.getBudgetPlanPeriodView({ planId, periodId: periods[0]!.id })).statusCode).toBe(200);

    const result = await view({ planId, period: periods[0]! });
    expect(result.lines[0]!.activity).toBe(0);
    expect(result.unbudgeted).toEqual([{ categoryId: transport.id, activity: -15 }]);
  });

  it('excludes planned transactions and balance adjustments', async () => {
    const { planId, periods, food, account } = await setup();

    await helpers.createPlannedTransaction({
      payload: {
        accountId: account.id,
        amount: 90,
        categoryId: food.id,
        transactionType: TRANSACTION_TYPES.expense,
        time: at({ period: periods[0]! }),
      },
      raw: true,
    });
    await helpers.balanceAdjustment({
      id: account.id,
      payload: { targetBalance: -300 as Decimal, time: at({ period: periods[0]! }) },
      raw: true,
    });

    const result = await view({ planId, period: periods[0]! });
    expect(result.lines[0]!.activity).toBe(0);
    expect(result.unbudgeted).toEqual([]);
  });

  it('excludes an excludeFromStats account and an account outside the plan', async () => {
    const { planId, periods, food, account } = await setup();
    const offPlan = await helpers.createAccount({ payload: helpers.buildAccountPayload({ name: 'off' }), raw: true });
    await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id], raw: true });

    await expense({ accountId: offPlan.id, categoryId: food.id, amount: 11, time: at({ period: periods[0]! }) });
    await expense({ accountId: account.id, categoryId: food.id, amount: 22, time: at({ period: periods[0]! }) });

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-22);

    await helpers.updateAccount({ id: account.id, payload: { excludeFromStats: true }, raw: true });

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(0);
  });

  it('converts a foreign-currency expense through refAmount', async () => {
    const { account, currency } = await helpers.createAccountWithNewCurrency({ currency: 'UAH' });
    await helpers.editUserCurrencyExchangeRate({
      pairs: [
        { baseCode: currency.code, quoteCode: global.BASE_CURRENCY!.code, rate: 0.1 },
        { baseCode: global.BASE_CURRENCY!.code, quoteCode: currency.code, rate: 10 },
      ],
    });

    const { planId, periods, food } = await setup();
    await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id], raw: true });

    await expense({ accountId: account.id, categoryId: food.id, amount: 1000, time: at({ period: periods[0]! }) });

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-100);
  });
});

describe('Budget plan period view: refunds', () => {
  it('leaves the original period untouched and credits the original category in the refund period', async () => {
    const { planId, periods, food, transport, account } = await setup();

    const [original] = await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: 1000,
      time: at({ period: periods[0]! }),
    });
    const [refund] = await income({
      accountId: account.id,
      categoryId: transport.id,
      amount: 400,
      time: at({ period: periods[2]! }),
    });
    await helpers.createSingleRefund({ originalTxId: original.id, refundTxId: refund.id }, true);

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-1000);
    expect((await view({ planId, period: periods[2]! })).lines[0]!.activity).toBe(400);
    expect((await view({ planId, period: periods[2]! })).unbudgeted).toEqual([]);
  });

  it('credits the original split category when the refund targets a split', async () => {
    const { planId, periods, food, transport, account } = await setup();

    const [original] = await expense({
      accountId: account.id,
      categoryId: transport.id,
      amount: 100,
      time: at({ period: periods[0]! }),
      splits: [{ categoryId: food.id, amount: 30 }],
    });
    const transactions = await helpers.getTransactions({ raw: true });
    const split = transactions!.find((transaction) => transaction.id === original.id)!.splits![0]!;

    const [refund] = await income({
      accountId: account.id,
      categoryId: transport.id,
      amount: 30,
      time: at({ period: periods[1]! }),
    });
    await helpers.createSingleRefund({ originalTxId: original.id, refundTxId: refund.id, splitId: split.id }, true);

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-30);
    expect((await view({ planId, period: periods[1]! })).lines[0]!.activity).toBe(30);
  });

  it('keeps its own category when the original is pre-epoch, off-plan, or missing', async () => {
    const { planId, periods, food, transport, account } = await setup();
    const offPlan = await helpers.createAccount({ payload: helpers.buildAccountPayload({ name: 'off' }), raw: true });
    await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id], raw: true });
    await helpers.createBudgetPlanLine({
      planId,
      payload: { name: 'Transport', categoryIds: [transport.id], sortOrder: 1, activeFrom: periods[0]!.startDate },
      raw: true,
    });

    const [preEpoch] = await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: 500,
      time: at({ period: periods[0]!, offsetMinutes: -1440 }),
    });
    const [offPlanOriginal] = await expense({
      accountId: offPlan.id,
      categoryId: food.id,
      amount: 500,
      time: at({ period: periods[0]! }),
    });

    const [refundA] = await income({
      accountId: account.id,
      categoryId: transport.id,
      amount: 10,
      time: at({ period: periods[1]! }),
    });
    const [refundB] = await income({
      accountId: account.id,
      categoryId: transport.id,
      amount: 20,
      time: at({ period: periods[1]! }),
    });
    const [refundC] = await income({
      accountId: account.id,
      categoryId: transport.id,
      amount: 30,
      time: at({ period: periods[1]! }),
    });

    await helpers.createSingleRefund({ originalTxId: preEpoch.id, refundTxId: refundA.id }, true);
    await helpers.createSingleRefund({ originalTxId: offPlanOriginal.id, refundTxId: refundB.id }, true);
    await helpers.createSingleRefund({ originalTxId: null, refundTxId: refundC.id }, true);

    const result = await view({ planId, period: periods[1]! });

    // The Food line, which holds both originals' category, stays untouched:
    // the refunds count as income on the category they carry themselves.
    expect(result.lines.map((line) => [line.name, line.activity])).toEqual([
      ['Food', 0],
      ['Transport', 60],
    ]);
    expect(result.unbudgeted).toEqual([]);
  });

  it('drops a refund whose counted original carries no category', async () => {
    const { planId, periods, food, account } = await setup();

    const [original] = await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: 100,
      time: at({ period: periods[0]! }),
    });
    const [refund] = await income({
      accountId: account.id,
      categoryId: food.id,
      amount: 40,
      time: at({ period: periods[1]! }),
    });
    await helpers.createSingleRefund({ originalTxId: original.id, refundTxId: refund.id }, true);

    // The create endpoint rejects an uncategorised non-transfer expense; imports produce them.
    await Transactions.update({ categoryId: null }, { where: { id: original.id } });

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(0);
    expect((await view({ planId, period: periods[1]! })).lines[0]!.activity).toBe(0);
  });

  it('does not count a refund paid into an account outside the plan', async () => {
    const { planId, periods, food, account } = await setup();
    const offPlan = await helpers.createAccount({ payload: helpers.buildAccountPayload({ name: 'off' }), raw: true });
    await helpers.setBudgetPlanAccounts({ planId, accountIds: [account.id], raw: true });

    const [original] = await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: 100,
      time: at({ period: periods[0]! }),
    });
    const [refund] = await income({
      accountId: offPlan.id,
      categoryId: food.id,
      amount: 40,
      time: at({ period: periods[0]! }),
    });
    await helpers.createSingleRefund({ originalTxId: original.id, refundTxId: refund.id }, true);

    expect((await view({ planId, period: periods[0]! })).lines[0]!.activity).toBe(-100);
  });
});

describe('Budget plan period view: line edits', () => {
  it('leaves a backdated period unchanged when a line swaps categories now', async () => {
    const { planId, periods, food, transport, account, line } = await setup();

    await expense({ accountId: account.id, categoryId: food.id, amount: 40, time: at({ period: periods[0]! }) });
    await expense({ accountId: account.id, categoryId: food.id, amount: 60, time: at({ period: periods[2]! }) });

    await helpers.updateBudgetPlanLine({
      planId,
      lineId: line.id,
      payload: { categoryIds: [transport.id] },
      raw: true,
    });

    const backdated = await view({ planId, period: periods[0]! });
    expect(backdated.lines[0]).toMatchObject({ categoryIds: [food.id], activity: -40 });
    expect(backdated.unbudgeted).toEqual([]);

    const current = await view({ planId, period: periods[2]! });
    expect(current.lines[0]).toMatchObject({ categoryIds: [transport.id], activity: 0 });
    expect(current.unbudgeted).toEqual([{ categoryId: food.id, activity: -60 }]);
  });

  it("returns an empty view and cash summary for a plan with no lines, and 404s on an unknown period, an unknown plan and another user's plan", async () => {
    const { plan } = await helpers.createBudgetPlan({ raw: true });
    const periods = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });
    const params = { planId: plan.id, periodId: periods[0]!.id, raw: true } as const;

    expect(await helpers.getBudgetPlanPeriodCashSummary(params)).toEqual({
      upcoming: { income: 0, expense: 0 },
      scheduledPayments: { received: 0, paid: 0, incoming: 0, outgoing: 0 },
      cashForecast: { openingBalance: 0, income: 0, spending: 0, otherMovements: 0, closingBalance: 0 },
    });
    expect(await helpers.getBudgetPlanPeriodView(params)).toEqual({
      period: { ...periods[0]!, isCurrent: true },
      header: { totalAssigned: 0, totalActivity: 0, totalAvailable: 0, totalCarriedIn: 0 },
      lines: [],
      groups: [],
      unbudgeted: [],
      pool: null,
      goals: null,
      coverage: null,
    });

    const unknownPeriod = { planId: plan.id, periodId: generateRandomRecordId() };
    const unknownPlan = { planId: generateRandomRecordId(), periodId: generateRandomRecordId() };
    for (const unknown of [unknownPeriod, unknownPlan]) {
      expect((await helpers.getBudgetPlanPeriodView(unknown)).statusCode).toBe(ERROR_CODES.NotFoundError);
      expect((await helpers.getBudgetPlanPeriodCashSummary(unknown)).statusCode).toBe(ERROR_CODES.NotFoundError);
    }

    const other = await helpers.provisionSecondUserWithBaseCurrency();
    const foreign = await helpers.asUser({
      cookies: other.cookies,
      fn: () => helpers.getBudgetPlanPeriodCashSummary({ planId: plan.id, periodId: periods[0]!.id }),
    });
    expect(foreign.statusCode).toBe(ERROR_CODES.NotFoundError);
  });
});

describe('Budget plan period view: plan currency decimals', () => {
  const assignAndSpend = async ({
    currencyCode,
    assigned,
    spent,
  }: {
    currencyCode: string;
    assigned: number;
    spent: number;
  }) => {
    const account = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ currencyCode }),
      raw: true,
    });
    const food = await helpers.addCustomCategory({ name: 'Food', color: '#111111', raw: true });
    const { plan } = await helpers.createBudgetPlan({
      payload: { accountIds: [account.id], epochDate: helpers.budgetPeriodStart({ monthsAgo: 1 }) },
      raw: true,
    });
    const periods = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });
    const line = await helpers.createBudgetPlanLine({
      planId: plan.id,
      payload: { name: 'Food', categoryIds: [food.id], activeFrom: periods[0]!.startDate },
      raw: true,
    });
    await helpers.setBudgetAssignment({
      planId: plan.id,
      periodId: periods[0]!.id,
      lineId: line.id,
      payload: { scope: 'this_period', amount: assigned },
      raw: true,
    });
    await expense({
      accountId: account.id,
      categoryId: food.id,
      amount: spent,
      time: at({ period: periods[0]! }),
    });

    const { periods: trend } = await helpers.getBudgetPlanTrends({ planId: plan.id, raw: true });

    return { result: await view({ planId: plan.id, period: periods[0]! }), trend: trend[0]! };
  };

  it.each([
    { currencyCode: 'KWD', assigned: 1.234, spent: 0.5, available: 0.734 },
    { currencyCode: 'JPY', assigned: 1500, spent: 400, available: 1100 },
  ])(
    'reports assigned, activity and available at the decimals of a $currencyCode plan, trends included',
    async ({ currencyCode, assigned, spent, available }) => {
      const { result, trend } = await helpers.asNewUserWithBaseCurrency({
        currencyCode,
        fn: () => assignAndSpend({ currencyCode, assigned, spent }),
      });

      expect(result.lines[0]).toMatchObject({ assigned, activity: -spent, available });
      expect(trend).toMatchObject({ periodId: result.period.id, assigned, activity: -spent, available, carriedIn: 0 });
      expect(trend.lines[0]).toMatchObject({ assigned, activity: -spent, available });
      expect(result.header).toEqual({
        totalAssigned: assigned,
        totalActivity: -spent,
        totalAvailable: available,
        totalCarriedIn: 0,
      });
    },
  );

  describe('pool cash held in a foreign account', () => {
    /** A pooled plan holding one USD account whose manual rate to the base is `rate`. */
    const openingCash = async ({ balance, rate, baseCode }: { balance: number; rate: number; baseCode: string }) => {
      await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
      await helpers.updateUserCurrency({ currency: { currencyCode: 'USD', liveRateUpdate: false }, raw: true });
      await helpers.editCurrencyExchangeRate({
        pairs: [
          { baseCode: 'USD', quoteCode: baseCode, rate },
          { baseCode, quoteCode: 'USD', rate: 1 / rate },
        ],
      });
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ currencyCode: 'USD', initialBalance: balance }),
        raw: true,
      });
      const { plan } = await helpers.createBudgetPlan({
        payload: {
          accountIds: [account.id],
          epochDate: helpers.budgetPeriodStart({ monthsAgo: 1 }),
          poolEnabled: true,
        },
        raw: true,
      });
      const periods = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });

      return (await view({ planId: plan.id, period: periods[0]! })).pool!;
    };

    it('values a USD opening at 3 decimals in a KWD plan', async () => {
      const pool = await helpers.asNewUserWithBaseCurrency({
        currencyCode: 'KWD',
        fn: () => openingCash({ balance: 1.23, rate: 0.30712, baseCode: 'KWD' }),
      });

      expect(pool.flow.leftOver).toBe(0.378);
      expect(pool.balance.cash).toBe(0.378);
    });

    it('does not round a USD opening to whole yen before the rate is applied', async () => {
      const pool = await helpers.asNewUserWithBaseCurrency({
        currencyCode: 'JPY',
        fn: () => openingCash({ balance: 0.6, rate: 100, baseCode: 'JPY' }),
      });

      expect(pool.flow.leftOver).toBe(60);
      expect(pool.balance.cash).toBe(60);
    });

    it('values a custom-currency opening through its USD quote', async () => {
      const baseCode = global.BASE_CURRENCY.code;
      await helpers.addUserCurrencies({ currencyCodes: ['USD'], raw: true });
      await helpers.updateUserCurrency({ currency: { currencyCode: 'USD', liveRateUpdate: false }, raw: true });
      await helpers.editCurrencyExchangeRate({
        pairs: [
          { baseCode: 'USD', quoteCode: baseCode, rate: 4 },
          { baseCode, quoteCode: 'USD', rate: 0.25 },
        ],
      });
      await helpers.createCustomCurrency({
        payload: { code: 'SAT', name: 'Satoshi', decimals: 8, rate: { value: 0.5, quoteCode: 'USD' } },
        raw: true,
      });
      const account = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ currencyCode: 'SAT', initialBalance: 3 }),
        raw: true,
      });
      const { plan } = await helpers.createBudgetPlan({
        payload: {
          accountIds: [account.id],
          epochDate: helpers.budgetPeriodStart({ monthsAgo: 1 }),
          poolEnabled: true,
        },
        raw: true,
      });
      await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 10,
          transactionType: TRANSACTION_TYPES.income,
        }),
        raw: true,
      });
      const periods = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });

      const { pool } = await view({ planId: plan.id, period: periods[0]! });

      // 3 SAT x 0.5 USD x 4 base per USD; the income after the opening day is not part of it.
      expect(pool!.flow.leftOver).toBe(6);
    });
  });
});
