import { ACCOUNT_STATUSES, SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { toUtcDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { startOfDay } from 'date-fns';

const day = ({ days }: { days: number }) => toUtcDateString(new Date(Date.now() + days * 86_400_000));
const noonOf = ({ days }: { days: number }) => `${day({ days })}T12:00:00.000Z`;

/** Owes 1000 at 1% a month and pays 600: 590 of principal now, then a last payment of 414.1. */
const openLoan = ({ dueInDays, ...rest }: { name: string; dueInDays: number; [key: string]: unknown }) =>
  helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({
      currencyCode: global.BASE_CURRENCY_CODE,
      initialBalance: 1000,
      originalPrincipal: 1000,
      interestRate: 12,
      termMonths: null,
      minPayment: null,
      plannedPayment: 600,
      paymentDayOfMonth: Number(day({ days: dueInDays }).slice(8, 10)),
      ...rest,
    }),
    raw: true,
  });

const summary = async () => helpers.getSubscriptionsSummary({ includeLoans: true, raw: true });

const recorded = async ({ id }: { id: string }) =>
  (await helpers.getTransactions({ includeTransferTarget: true, raw: true })).find((tx) => tx.id === id);

describe('Loan payments among recurring occurrences', () => {
  it('projects loan payments until payoff, hides recorded ones, and feeds the summary, forecast and stats', async () => {
    const range = { from: day({ days: 0 }), to: day({ days: 120 }) };
    const occurrences = async () => helpers.getSubscriptionOccurrences({ ...range, includeLoans: true, raw: true });
    const named = async ({ name }: { name: string }) =>
      (await occurrences()).filter((occurrence) => occurrence.name === name);
    expect(await occurrences()).toEqual([]);
    expect((await summary()).loans).toEqual({
      estimatedMonthlyCost: 0,
      projectedYearlyCost: 0,
      percentOfIncome: null,
      activeCount: 0,
    });

    await helpers.seedUsdExchangeRates({
      date: startOfDay(new Date()),
      ratesPerUsd: { AED: helpers.AED_PER_USD, INR: helpers.INR_PER_USD_AFTER },
    });
    await helpers.addUserCurrencies({ currencyCodes: ['INR'] });
    const cash = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 5000 }),
      raw: true,
    });

    const car = await openLoan({ name: 'Car', dueInDays: 3 });
    const [first, last, ...rest] = await named({ name: 'Car' });
    expect(rest).toEqual([]);
    expect(first).toEqual({
      subscriptionId: null,
      loanId: car.id,
      name: 'Car',
      date: day({ days: 3 }),
      dueDate: day({ days: 3 }),
      transactionType: 'expense',
      accountId: null,
      categoryId: expect.any(String),
      amount: 600,
      currencyCode: global.BASE_CURRENCY_CODE,
      refAmount: 600,
      refPrincipal: 590,
      spending: { amount: 600, refAmount: 600 },
    });
    expect(last).toMatchObject({ amount: 414.1, refPrincipal: 410 });
    // A later window skips the first payment without giving its amount to the next one.
    expect(
      await helpers.getSubscriptionOccurrences({ ...range, from: day({ days: 10 }), includeLoans: true, raw: true }),
    ).toEqual([last]);

    expect(await helpers.getSubscriptionOccurrences({ ...range, raw: true })).toEqual([]);

    expect(await helpers.getSubscriptionsSummary({ raw: true })).toMatchObject({
      estimatedMonthlyCost: 0,
      activeCount: { expense: 0, income: 0 },
    });
    // The loan ends with its second payment, so the year adds up two, not twelve.
    const loanCosts = { estimatedMonthlyCost: 600, projectedYearlyCost: 1014.1, percentOfIncome: null };
    const withLoans = {
      ...loanCosts,
      activeCount: { expense: 1, income: 0 },
      loans: { ...loanCosts, activeCount: 1 },
    };
    expect(await summary()).toMatchObject(withLoans);

    const forecast = async ({ accountIds }: { accountIds?: (typeof cash.id)[] } = {}) =>
      (
        await helpers.getBalanceForecast({ from: day({ days: 2 }), to: day({ days: 3 }), accountIds, raw: true })
      ).days.map(({ balance }) => balance);
    expect(await forecast()).toEqual([5000, 4400]);
    expect(await forecast({ accountIds: [cash.id] })).toEqual([5000, 5000]);

    const expenses = async () =>
      (
        await helpers.getCashFlow({
          from: day({ days: 0 }),
          to: day({ days: 20 }),
          granularity: 'monthly',
          includeRecurring: true,
          raw: true,
        })
      ).totals.expenses;
    expect(await expenses()).toBe(600);
    await helpers.updateLoan({ id: car.id, payload: { countPrincipalAsSpending: false }, raw: true });
    expect(await expenses()).toBe(10);
    const interestOnly = { spending: { amount: 10, refAmount: 10 } };
    expect((await named({ name: 'Car' }))[0]).toMatchObject({ amount: 600, ...interestOnly });

    const beforeRupee = (await summary()).loans!;
    await openLoan({
      name: 'Rupee',
      dueInDays: 5,
      currencyCode: 'INR',
      plannedPayment: 640,
      countPrincipalAsSpending: false,
    });
    expect((await named({ name: 'Rupee' }))[0]).toMatchObject({
      amount: 640,
      currencyCode: 'INR',
      refAmount: 640 * helpers.INR_TO_AED_AFTER,
      refPrincipal: 19.69,
      spending: { amount: 10, refAmount: 0.31 },
    });
    // 640 now and a last payment of 373.7, both converted.
    const withRupee = (await summary()).loans!;
    expect(withRupee.estimatedMonthlyCost - beforeRupee.estimatedMonthlyCost).toBeCloseTo(20, 2);
    expect(withRupee.projectedYearlyCost - beforeRupee.projectedYearlyCost).toBeCloseTo(31.68, 2);

    await openLoan({ name: 'No payment day', dueInDays: 3, paymentDayOfMonth: null });
    await openLoan({ name: 'No planned payment', dueInDays: 3, plannedPayment: null });
    expect(await named({ name: 'No payment day' })).toEqual([]);
    expect(await named({ name: 'No planned payment' })).toEqual([]);

    // Paid ahead of its due date: the coming payment is covered, the last one stays.
    const { cashLeg } = await helpers.payLoan({
      accountId: cash.id,
      loanId: car.id,
      amount: 600,
      principal: 590,
      time: noonOf({ days: 0 }),
    });
    expect(await named({ name: 'Car' })).toEqual([{ ...last, spending: { amount: 4.1, refAmount: 4.1 } }]);
    expect(await recorded(cashLeg)).toMatchObject({ amount: 600, ...interestOnly });

    // Paid late: it covers the due date that passed, not the next one.
    const late = await openLoan({ name: 'Late', dueInDays: -3 });
    const beforePayment = await named({ name: 'Late' });
    expect(beforePayment.every(({ date }) => date > day({ days: 0 }))).toBe(true);
    await helpers.payLoan({
      accountId: cash.id,
      loanId: late.id,
      amount: 600,
      principal: 590,
      time: noonOf({ days: 0 }),
    });
    expect((await named({ name: 'Late' })).map(({ date, amount }) => ({ date, amount }))).toEqual([
      { date: beforePayment[0]!.date, amount: 414.1 },
    ]);

    const { cashLeg: allPrincipal } = await helpers.payLoan({
      accountId: cash.id,
      loanId: car.id,
      amount: 410,
      time: noonOf({ days: 0 }),
    });
    expect(await named({ name: 'Car' })).toEqual([]);
    expect(await recorded(allPrincipal)).toMatchObject({ amount: 410, spending: { amount: 0, refAmount: 0 } });

    // The first payment comes a month after the loan starts.
    await openLoan({ name: 'Due today', dueInDays: 0 });
    await openLoan({ name: 'Started today', dueInDays: 0, startDate: day({ days: 0 }) });
    expect((await named({ name: 'Due today' }))[0]).toMatchObject({ date: day({ days: 0 }) });
    expect((await named({ name: 'Started today' }))[0]!.date > day({ days: 0 })).toBe(true);

    const category = await helpers.addCustomCategory({ name: 'Loans', color: '#FF0000', raw: true });
    const tag = await helpers.createTag({ payload: { name: 'Loans', color: '#FF0000' }, raw: true });
    const fixed = await openLoan({
      name: 'Fixed principal',
      dueInDays: 3,
      plannedPayment: null,
      fixedPrincipal: 600,
      defaultCategoryId: category.id,
      paymentTagIds: [tag.id],
    });
    const fixedPayments = await named({ name: 'Fixed principal' });
    expect(fixedPayments.map(({ amount, categoryId }) => ({ amount, categoryId }))).toEqual([
      { amount: 610, categoryId: category.id },
      { amount: 404, categoryId: category.id },
    ]);
    const tagged = await helpers.getCashFlow({
      from: day({ days: 0 }),
      to: day({ days: 20 }),
      granularity: 'monthly',
      includeRecurring: true,
      tagIds: [tag.id],
      raw: true,
    });
    expect(tagged.totals.expenses).toBe(610);

    const dates = (await occurrences()).map(({ date }) => date);
    expect(dates).toEqual(dates.toSorted());

    const { estimatedMonthlyCost, projectedYearlyCost, activeCount } = await summary();
    await helpers.createSubscription({
      name: 'Rent',
      type: SUBSCRIPTION_TYPES.bill,
      expectedAmount: 50,
      expectedCurrencyCode: global.BASE_CURRENCY_CODE,
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      startDate: day({ days: 3 }),
      raw: true,
    });
    expect(await summary()).toMatchObject({
      estimatedMonthlyCost: expect.closeTo(estimatedMonthlyCost + 50, 2),
      projectedYearlyCost: expect.closeTo(projectedYearlyCost + 600, 2),
      activeCount: { expense: activeCount.expense + 1, income: 0 },
    });
    const bills = await helpers.getSubscriptionsSummary({
      type: SUBSCRIPTION_TYPES.bill,
      includeLoans: true,
      raw: true,
    });
    expect(bills).toMatchObject({ estimatedMonthlyCost: 50, activeCount: { expense: 1, income: 0 } });
    expect(bills).not.toHaveProperty('loans');

    // Ten years of payments left, with this month's already made: the next twelve still count, and no more.
    const yearlyCostBefore = (await summary()).loans!.projectedYearlyCost;
    const long = await openLoan({
      name: 'Long',
      dueInDays: 3,
      initialBalance: 1200,
      interestRate: 0,
      plannedPayment: 10,
    });
    await helpers.payLoan({ accountId: cash.id, loanId: long.id, amount: 10, time: noonOf({ days: 0 }) });
    expect((await named({ name: 'Long' }))[0]!.date > day({ days: 20 })).toBe(true);
    expect((await summary()).loans!.projectedYearlyCost - yearlyCostBefore).toBeCloseTo(120, 2);

    await helpers.updateAccount({ id: fixed.id, payload: { status: ACCOUNT_STATUSES.archived }, raw: true });
    expect(await named({ name: 'Fixed principal' })).toEqual([]);

    const { cookies } = await helpers.provisionSecondUserWithBaseCurrency();
    expect(await helpers.asUser({ cookies, fn: occurrences })).toEqual([]);
  });
});
