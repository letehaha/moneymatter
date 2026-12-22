import { SUBSCRIPTION_FREQUENCIES, TRANSACTION_TYPES } from '@bt/shared/types';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

const day = ({ days }: { days: number }) => toUtcDateString(new Date(Date.now() + days * 86_400_000));
const RANGE = () => ({ from: day({ days: 0 }), to: day({ days: 20 }) });

const monthly = ({
  dueInDays,
  ...rest
}: {
  name: string;
  dueInDays: number;
  expectedAmount: number;
  transactionType: TRANSACTION_TYPES;
  categoryId: string;
  accountId?: string;
  payeeId?: string;
  tagIds?: string[];
}) =>
  helpers.createSubscription({
    expectedCurrencyCode: global.BASE_CURRENCY_CODE,
    frequency: SUBSCRIPTION_FREQUENCIES.monthly,
    startDate: day({ days: dueInDays }),
    dueDate: day({ days: dueInDays }),
    ...rest,
    raw: true,
  });

const seed = async () => {
  const [mainAccount, otherAccount, food, salary] = await Promise.all([
    helpers.createAccount({ raw: true }),
    helpers.createAccount({ raw: true }),
    helpers.addCustomCategory({ name: 'Food', color: '#111111', raw: true }),
    helpers.addCustomCategory({ name: 'Salary', color: '#222222', raw: true }),
  ]);
  await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({
      accountId: mainAccount.id,
      amount: 10,
      transactionType: TRANSACTION_TYPES.expense,
    }),
    raw: true,
  });
  const gym = await monthly({
    name: 'Gym',
    dueInDays: 3,
    expectedAmount: 30,
    transactionType: TRANSACTION_TYPES.expense,
    categoryId: food.id,
    accountId: mainAccount.id,
  });
  await monthly({
    name: 'Box',
    dueInDays: 4,
    expectedAmount: 40,
    transactionType: TRANSACTION_TYPES.expense,
    categoryId: food.id,
  });
  await monthly({
    name: 'Pay',
    dueInDays: 5,
    expectedAmount: 100,
    transactionType: TRANSACTION_TYPES.income,
    categoryId: salary.id,
    accountId: otherAccount.id,
  });
  return { mainAccount, otherAccount, food, salary, gym };
};

type ByType = Record<string, { income: number; expense: number }>;

const categoryTotals = ({ periods }: { periods: { categories?: { categoryId: string; expenseAmount: number }[] }[] }) =>
  periods
    .flatMap((period) => period.categories ?? [])
    .reduce<Record<string, number>>(
      (acc, { categoryId, expenseAmount }) => ({ ...acc, [categoryId]: (acc[categoryId] ?? 0) + expenseAmount }),
      {},
    );

describe('includeRecurring on dashboard stats', () => {
  it('adds projected payments to cash-flow and spendings-by-categories, scoped like real rows', async () => {
    const { mainAccount, otherAccount, food, salary, gym } = await seed();
    const cashFlow = (params: Omit<Partial<Parameters<typeof helpers.getCashFlow>[0]>, 'raw'> = {}) =>
      helpers.getCashFlow({ ...RANGE(), granularity: 'monthly', ...params, raw: true });
    const byType = async (params: Parameters<typeof helpers.getSpendingsByCategories>[0] = {}) =>
      (await helpers.getSpendingsByCategories({ ...RANGE(), groupByType: true, raw: true, ...params })) as ByType;

    expect((await byType())[food.id]).toBeUndefined();

    const withRecurringByType = await byType({ includeRecurring: true });
    expect(withRecurringByType[food.id]).toMatchObject({ expense: 70, income: 0 });
    expect(withRecurringByType[salary.id]).toMatchObject({ expense: 0, income: 100 });

    const flat = (await helpers.getSpendingsByCategories({ ...RANGE(), includeRecurring: true, raw: true })) as Record<
      string,
      { amount: number }
    >;
    expect(flat[food.id]!.amount).toBe(70);
    expect(flat[salary.id]).toBeUndefined();

    const months = await helpers.getMonthlySpendingsByCategories({
      ...RANGE(),
      categoryIds: [food.id, salary.id],
      includeRecurring: true,
      raw: true,
    });
    const monthlySum = months.reduce(
      (acc, { categories }) => ({
        food: acc.food + (categories[food.id]?.expense ?? 0),
        salary: acc.salary + (categories[salary.id]?.income ?? 0),
      }),
      { food: 0, salary: 0 },
    );
    expect(monthlySum).toEqual({ food: 70, salary: 100 });

    const salaryOnly = await byType({ includeRecurring: true, categoryIds: [salary.id] });
    expect(salaryOnly[food.id]).toBeUndefined();
    expect(salaryOnly[salary.id]).toMatchObject({ income: 100 });

    expect((await byType({ includeRecurring: true, excludedCategoryIds: [food.id] }))[food.id]).toBeUndefined();

    const mainOnlyByType = await byType({ includeRecurring: true, accountIds: [mainAccount.id] });
    expect(mainOnlyByType[food.id]).toMatchObject({ expense: 30 });
    expect(mainOnlyByType[salary.id]).toBeUndefined();

    expect((await cashFlow()).totals).toMatchObject({ income: 0, expenses: 10 });

    const withRecurring = await cashFlow({ includeRecurring: true });
    expect(withRecurring.totals).toMatchObject({ income: 100, expenses: 80 });
    expect(categoryTotals(withRecurring)[food.id]).toBe(70);

    const daily = await cashFlow({ granularity: 'daily', includeRecurring: true });
    expect(daily.periods.find((period) => period.periodStart === day({ days: 3 }))).toMatchObject({ expenses: 30 });
    expect(daily.periods.find((period) => period.periodStart === day({ days: 5 }))).toMatchObject({ income: 100 });

    expect((await cashFlow({ includeRecurring: true, accountIds: [mainAccount.id] })).totals).toMatchObject({
      income: 0,
      expenses: 40,
    });

    const foodHidden = await cashFlow({ includeRecurring: true, excludedCategoryIds: [food.id] });
    expect(foodHidden.totals).toMatchObject({ income: 100, expenses: 10 });

    // On the other account, so it sits outside a main-account report while Gym stays inside.
    const [planned] = await helpers.createPlannedTransaction({
      payload: {
        accountId: otherAccount.id,
        amount: 30,
        categoryId: food.id,
        transactionType: TRANSACTION_TYPES.expense,
        time: `${day({ days: 4 })}T12:00:00.000Z`,
      },
      raw: true,
    });
    await helpers.linkTransactionsToSubscription({ id: gym.id, transactionIds: [planned.id], raw: true });
    expect((await cashFlow({ includeRecurring: true })).totals).toMatchObject({ expenses: 80 });
    expect((await cashFlow({ includeRecurring: true, excludePlanned: true })).totals).toMatchObject({ expenses: 80 });
    expect((await cashFlow()).totals).toMatchObject({ expenses: 40 });
    expect((await cashFlow({ includeRecurring: true, accountIds: [mainAccount.id] })).totals).toMatchObject({
      expenses: 40,
    });

    await helpers.updateAccount({ id: otherAccount.id, payload: { excludeFromStats: true }, raw: true });
    expect((await cashFlow({ includeRecurring: true })).totals).toMatchObject({ income: 0, expenses: 80 });
    expect((await byType({ includeRecurring: true }))[salary.id]).toBeUndefined();

    const [tag, payee] = await Promise.all([
      helpers.createTag({ payload: { name: 'Fun', color: '#333333' }, raw: true }),
      helpers.createPayee({ payload: { name: 'Shop' }, raw: true }),
    ]);
    await monthly({
      name: 'Tagged',
      dueInDays: 6,
      expectedAmount: 7,
      transactionType: TRANSACTION_TYPES.expense,
      categoryId: food.id,
      tagIds: [tag.id],
    });
    await monthly({
      name: 'With payee',
      dueInDays: 7,
      expectedAmount: 9,
      transactionType: TRANSACTION_TYPES.expense,
      categoryId: food.id,
      payeeId: payee.id,
    });
    expect((await cashFlow({ includeRecurring: true, tagIds: [tag.id] })).totals).toMatchObject({ expenses: 7 });
    expect((await cashFlow({ includeRecurring: true, excludedTagIds: [tag.id] })).totals).toMatchObject({
      expenses: 89,
    });
    expect((await cashFlow({ includeRecurring: true, payeeIds: [payee.id] })).totals).toMatchObject({ expenses: 9 });
    expect((await cashFlow({ includeRecurring: true, excludedPayeeIds: [payee.id] })).totals).toMatchObject({
      expenses: 87,
    });
    expect((await byType({ includeRecurring: true, tagIds: [tag.id] }))[food.id]).toMatchObject({ expense: 7 });
    expect((await byType({ includeRecurring: true, excludedPayeeIds: [payee.id] }))[food.id]).toMatchObject({
      expense: 77,
    });

    await helpers.createSubscription({
      name: 'Late',
      expectedAmount: 5,
      expectedCurrencyCode: global.BASE_CURRENCY_CODE,
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: -3 }),
      dueDate: day({ days: -3 }),
      categoryId: food.id,
      raw: true,
    });
    // A zone whose calendar day differs from UTC's right now.
    const timezone = new Date().getUTCHours() >= 11 ? 'Pacific/Kiritimati' : 'Etc/GMT+12';
    await helpers.patchUserSettings({ patch: { timezone } });
    const localToday = toZonedDateString({ date: new Date(), timezone });
    const localTodayExpenses = async ({ includeRecurring }: { includeRecurring: boolean }) => {
      const { periods } = await cashFlow({ from: localToday, granularity: 'daily', includeRecurring });
      return periods.find((period) => period.periodStart === localToday)!.expenses;
    };
    expect(localToday).not.toBe(day({ days: 0 }));
    expect(
      (await localTodayExpenses({ includeRecurring: true })) - (await localTodayExpenses({ includeRecurring: false })),
    ).toBe(5);
  });
});
