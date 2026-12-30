import { SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_INTERVAL_UNITS, TRANSACTION_TYPES } from '@bt/shared/types';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';
import { addMonths, startOfDay } from 'date-fns';

const day = ({ days }: { days: number }) => toUtcDateString(new Date(Date.now() + days * 86_400_000));

const subscription = ({
  frequency,
  ...rest
}: {
  name: string;
  frequency: SUBSCRIPTION_FREQUENCIES;
  intervalUnit?: SUBSCRIPTION_INTERVAL_UNITS;
  intervalCount?: number;
  startDate: string;
  dueDate?: string;
  accountId?: string;
  expectedAmount?: number | null;
  expectedCurrencyCode?: string | null;
  maxOccurrences?: number;
}) =>
  helpers.createSubscription({
    expectedAmount: 20,
    expectedCurrencyCode: global.BASE_CURRENCY_CODE,
    frequency,
    ...rest,
    raw: true,
  });

const datesOf = ({ occurrences, name }: { occurrences: { name: string; date: string }[]; name: string }) =>
  occurrences.filter((occurrence) => occurrence.name === name).map((occurrence) => occurrence.date);

describe('GET /subscriptions/occurrences', () => {
  it('projects unpaid payments from local today on, converts them, and lets linked planned rows stand in', async () => {
    const range = { from: day({ days: 0 }), to: day({ days: 27 }) };
    expect(await helpers.getSubscriptionOccurrences({ ...range, raw: true })).toEqual([]);

    await helpers.seedUsdExchangeRates({
      date: startOfDay(new Date()),
      ratesPerUsd: { AED: helpers.AED_PER_USD, INR: helpers.INR_PER_USD_AFTER },
    });
    await helpers.addUserCurrencies({ currencyCodes: ['INR'] });

    const weekly = await subscription({
      name: 'Box',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: 2 }),
    });
    await subscription({
      name: 'Gym',
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      startDate: day({ days: 5 }),
      dueDate: day({ days: 5 }),
    });
    await subscription({
      name: 'Streaming',
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      startDate: day({ days: 10 }),
      dueDate: day({ days: 10 }),
      expectedAmount: 64,
      expectedCurrencyCode: 'INR',
    });
    await subscription({
      name: 'No amount',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: 1 }),
      expectedAmount: null,
      expectedCurrencyCode: null,
    });

    const occurrences = await helpers.getSubscriptionOccurrences({ ...range, raw: true });

    expect(datesOf({ occurrences, name: 'Box' })).toEqual([2, 9, 16, 23].map((days) => day({ days })));
    expect(datesOf({ occurrences, name: 'Gym' })).toEqual([day({ days: 5 })]);
    expect(datesOf({ occurrences, name: 'No amount' })).toEqual([]);
    expect(occurrences.map((occurrence) => occurrence.date)).toEqual(
      occurrences.map((occurrence) => occurrence.date).toSorted(),
    );
    expect(occurrences.find((occurrence) => occurrence.name === 'Box')).toEqual({
      subscriptionId: weekly.id,
      name: 'Box',
      date: day({ days: 2 }),
      dueDate: day({ days: 2 }),
      transactionType: TRANSACTION_TYPES.expense,
      accountId: null,
      categoryId: null,
      amount: 20,
      currencyCode: global.BASE_CURRENCY_CODE,
      refAmount: 20,
    });
    expect(occurrences.find((occurrence) => occurrence.name === 'Streaming')).toMatchObject({
      date: day({ days: 10 }),
      amount: 64,
      currencyCode: 'INR',
      refAmount: 64 * helpers.INR_TO_AED_AFTER,
    });

    const later = await helpers.getSubscriptionOccurrences({
      from: day({ days: 10 }),
      to: day({ days: 27 }),
      raw: true,
    });
    expect(later.map((occurrence) => [occurrence.name, occurrence.date])).toEqual([
      ['Streaming', day({ days: 10 })],
      ['Box', day({ days: 16 })],
      ['Box', day({ days: 23 })],
    ]);

    expect(
      await helpers.getSubscriptionOccurrences({ from: day({ days: -30 }), to: day({ days: -1 }), raw: true }),
    ).toEqual([]);

    const invalid = [
      { from: day({ days: 5 }), to: day({ days: 1 }) },
      { from: day({ days: 0 }), to: day({ days: 366 }) },
    ];
    for (const query of invalid) {
      const res = await helpers.getSubscriptionOccurrences(query);
      expect({ query, status: res.statusCode }).toEqual({ query, status: ERROR_CODES.ValidationError });
    }
    expect(
      (await helpers.getSubscriptionOccurrences({ from: day({ days: 0 }), to: day({ days: 365 }) })).statusCode,
    ).toBe(200);

    const overdue = await subscription({
      name: 'Rent',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: -3 }),
      dueDate: day({ days: -3 }),
    });
    expect((await helpers.getOpenSubscriptionPeriod({ id: overdue.id })).dueDate).toBe(day({ days: -3 }));

    const capped = await subscription({
      name: 'Course',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: 1 }),
      dueDate: day({ days: 1 }),
      maxOccurrences: 3,
    });

    const twoMonths = { from: day({ days: 0 }), to: day({ days: 60 }) };
    const longer = await helpers.getSubscriptionOccurrences({ ...twoMonths, raw: true });

    expect(datesOf({ occurrences: longer, name: 'Rent' }).slice(0, 2)).toEqual([day({ days: 0 }), day({ days: 4 })]);
    expect(
      longer
        .filter((occurrence) => occurrence.name === 'Rent')
        .slice(0, 2)
        .map((occurrence) => occurrence.dueDate),
    ).toEqual([day({ days: -3 }), day({ days: 4 })]);
    expect(datesOf({ occurrences: longer, name: 'Course' })).toEqual([1, 8, 15].map((days) => day({ days })));

    await helpers.payOpenSubscriptionPeriod({ id: capped.id });
    const afterPayment = await helpers.getSubscriptionOccurrences({ ...twoMonths, raw: true });
    expect(datesOf({ occurrences: afterPayment, name: 'Course' })).toEqual([8, 15].map((days) => day({ days })));

    const account = await helpers.createAccount({ raw: true });
    const linkPlanned = async ({ subscriptionId, days }: { subscriptionId: string; days: number }) => {
      const [planned] = await helpers.createPlannedTransaction({
        payload: {
          accountId: account.id,
          amount: 20,
          transactionType: TRANSACTION_TYPES.expense,
          time: `${day({ days })}T12:00:00.000Z`,
        },
        raw: true,
      });
      await helpers.linkTransactionsToSubscription({ id: subscriptionId, transactionIds: [planned.id], raw: true });
    };
    const weeklyOnce = { frequency: SUBSCRIPTION_FREQUENCIES.weekly, startDate: day({ days: 2 }), maxOccurrences: 1 };

    const linked = await subscription({
      name: 'Linked box',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: 2 }),
      accountId: account.id,
    });
    await linkPlanned({ subscriptionId: linked.id, days: 3 });
    // Weekly tolerance is 3 days.
    await linkPlanned({ subscriptionId: (await subscription({ name: 'At tolerance', ...weeklyOnce })).id, days: 5 });
    await linkPlanned({ subscriptionId: (await subscription({ name: 'Past tolerance', ...weeklyOnce })).id, days: 6 });
    const everyOtherDay = await subscription({
      name: 'Every other day',
      frequency: SUBSCRIPTION_FREQUENCIES.custom,
      intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.day,
      intervalCount: 2,
      startDate: day({ days: 2 }),
      maxOccurrences: 2,
    });
    await linkPlanned({ subscriptionId: everyOtherDay.id, days: 3 });

    const deduped = await helpers.getSubscriptionOccurrences({ ...range, raw: true });
    expect(datesOf({ occurrences: deduped, name: 'Linked box' })).toEqual([9, 16, 23].map((days) => day({ days })));
    expect(datesOf({ occurrences: deduped, name: 'At tolerance' })).toEqual([]);
    expect(datesOf({ occurrences: deduped, name: 'Past tolerance' })).toEqual([day({ days: 2 })]);
    expect(datesOf({ occurrences: deduped, name: 'Every other day' })).toEqual([day({ days: 4 })]);

    const withoutPlans = await helpers.getSubscriptionOccurrences({ ...range, excludePlanned: true, raw: true });
    expect(datesOf({ occurrences: withoutPlans, name: 'Linked box' })).toEqual(
      [2, 9, 16, 23].map((days) => day({ days })),
    );
    expect(datesOf({ occurrences: withoutPlans, name: 'At tolerance' })).toEqual([day({ days: 2 })]);

    // This plan's match window closed, so only `ignoreExpiredPlans` brings the overdue payment back.
    const stale = await subscription({
      name: 'Stale plan',
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      startDate: day({ days: -8 }),
      dueDate: day({ days: -8 }),
    });
    await linkPlanned({ subscriptionId: stale.id, days: -9 });
    const covered = await helpers.getSubscriptionOccurrences({ ...range, raw: true });
    expect(covered.filter((occurrence) => occurrence.dueDate === day({ days: -8 }))).toEqual([]);
    const ignoringExpired = await helpers.getSubscriptionOccurrences({ ...range, ignoreExpiredPlans: true, raw: true });
    expect(ignoringExpired.filter((occurrence) => occurrence.dueDate === day({ days: -8 }))).toEqual([
      expect.objectContaining({ name: 'Stale plan', date: day({ days: 0 }) }),
    ]);
    expect(datesOf({ occurrences: ignoringExpired, name: 'At tolerance' })).toEqual([]);

    const pay = async ({ days }: { days: number }) => {
      const [payment] = await helpers.createTransaction({
        payload: helpers.buildTransactionPayload({
          accountId: account.id,
          amount: 20,
          time: `${day({ days })}T00:00:00.000Z`,
        }),
        raw: true,
      });
      return payment.id;
    };
    const dueDatesOf = async ({ name }: { name: string }) =>
      (await helpers.getSubscriptionOccurrences({ ...range, raw: true }))
        .filter((occurrence) => occurrence.name === name)
        .map((occurrence) => occurrence.dueDate);

    const paidByLink = await subscription({
      name: 'Paid by link',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: -9 }),
      dueDate: day({ days: -9 }),
      maxOccurrences: 3,
    });
    expect(await dueDatesOf({ name: 'Paid by link' })).toEqual([-9, 5].map((days) => day({ days })));
    const paymentIds = [await pay({ days: -9 })];
    await helpers.linkTransactionsToSubscription({ id: paidByLink.id, transactionIds: paymentIds, raw: true });
    expect(await dueDatesOf({ name: 'Paid by link' })).toEqual([-2, 5].map((days) => day({ days })));
    await helpers.unlinkTransactionsFromSubscription({ id: paidByLink.id, transactionIds: paymentIds, raw: true });
    expect(await dueDatesOf({ name: 'Paid by link' })).toEqual([-9, 5].map((days) => day({ days })));
    // Weekly tolerance is 3 days.
    const tooEarly = await pay({ days: -13 });
    await helpers.linkTransactionsToSubscription({ id: paidByLink.id, transactionIds: [tooEarly], raw: true });
    expect(await dueDatesOf({ name: 'Paid by link' })).toEqual([-9, 5].map((days) => day({ days })));
    const early = await pay({ days: -12 });
    await helpers.linkTransactionsToSubscription({ id: paidByLink.id, transactionIds: [early], raw: true });
    expect(await dueDatesOf({ name: 'Paid by link' })).toEqual([-2, 5].map((days) => day({ days })));

    // Each payment is a day from the next date too, yet covers only its own, closed one.
    const daily = await subscription({
      name: 'Daily',
      frequency: SUBSCRIPTION_FREQUENCIES.custom,
      intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.day,
      intervalCount: 1,
      startDate: day({ days: -1 }),
      dueDate: day({ days: -1 }),
      maxOccurrences: 3,
    });
    await helpers.payOpenSubscriptionPeriod({ id: daily.id });
    await helpers.linkTransactionsToSubscription({
      id: daily.id,
      transactionIds: [await pay({ days: -1 }), await pay({ days: -1 })],
      raw: true,
    });
    expect(await dueDatesOf({ name: 'Daily' })).toEqual([0, 1].map((days) => day({ days })));

    // Nearer the next date, but it already settled the late one.
    const paidLate = await subscription({
      name: 'Paid late',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: -6 }),
      dueDate: day({ days: -6 }),
    });
    const latePayment = await pay({ days: 0 });
    const { id: periodId } = await helpers.getOpenSubscriptionPeriod({ id: paidLate.id });
    await helpers.markSubscriptionPeriodPaid({ id: paidLate.id, periodId, transactionId: latePayment, raw: true });
    await helpers.linkTransactionsToSubscription({ id: paidLate.id, transactionIds: [latePayment], raw: true });
    expect(await dueDatesOf({ name: 'Paid late' })).toEqual([1, 8, 15, 22].map((days) => day({ days })));

    // Reverted, then linked: the paid period after it doesn't become due.
    const reverted = await subscription({
      name: 'Reverted',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: -9 }),
      dueDate: day({ days: -9 }),
      maxOccurrences: 3,
    });
    const { id: firstPeriodId } = await helpers.getOpenSubscriptionPeriod({ id: reverted.id });
    await helpers.payOpenSubscriptionPeriod({ id: reverted.id });
    await helpers.payOpenSubscriptionPeriod({ id: reverted.id });
    await helpers.revertSubscriptionPeriod({ id: reverted.id, periodId: firstPeriodId, raw: true });
    expect(await dueDatesOf({ name: 'Reverted' })).toEqual([-9, 5].map((days) => day({ days })));
    await helpers.linkTransactionsToSubscription({
      id: reverted.id,
      transactionIds: [await pay({ days: -9 })],
      raw: true,
    });
    expect(await dueDatesOf({ name: 'Reverted' })).toEqual([day({ days: 5 })]);

    // A paid period moved off its date still counts as closed.
    const moved = await subscription({
      name: 'Moved',
      frequency: SUBSCRIPTION_FREQUENCIES.weekly,
      startDate: day({ days: -9 }),
      dueDate: day({ days: -9 }),
      maxOccurrences: 3,
    });
    const { id: movedFirstId } = await helpers.getOpenSubscriptionPeriod({ id: moved.id });
    await helpers.payOpenSubscriptionPeriod({ id: moved.id });
    const { id: movedSecondId } = await helpers.getOpenSubscriptionPeriod({ id: moved.id });
    await helpers.moveSubscriptionPeriod({
      id: moved.id,
      periodId: movedSecondId,
      dueDate: day({ days: -1 }),
      raw: true,
    });
    await helpers.payOpenSubscriptionPeriod({ id: moved.id });
    await helpers.revertSubscriptionPeriod({ id: moved.id, periodId: movedFirstId, raw: true });
    expect(await dueDatesOf({ name: 'Moved' })).toEqual([-9, 5].map((days) => day({ days })));

    // No due date: the next one is estimated from the payment, so the payment doesn't cover it.
    const estimated = await subscription({
      name: 'Estimated daily',
      frequency: SUBSCRIPTION_FREQUENCIES.custom,
      intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.day,
      intervalCount: 1,
      startDate: day({ days: -1 }),
    });
    await helpers.linkTransactionsToSubscription({
      id: estimated.id,
      transactionIds: [await pay({ days: 0 })],
      raw: true,
    });
    expect((await dueDatesOf({ name: 'Estimated daily' }))[0]).toBe(day({ days: 1 }));

    // No dueDate: later dates keep the latest payment's day, never the start date's.
    const paidDay = day({ days: -5 });
    const insurance = await subscription({
      name: 'Insurance',
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      startDate: `${day({ days: -100 }).slice(0, 8)}${paidDay.endsWith('-01') ? '15' : '01'}`,
      accountId: account.id,
    });
    const [payment] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: account.id, time: `${paidDay}T12:00:00.000Z` }),
      raw: true,
    });
    await helpers.linkTransactionsToSubscription({ id: insurance.id, transactionIds: [payment.id], raw: true });
    const hundredDays = { from: day({ days: 0 }), to: day({ days: 100 }) };
    const insuranceDates = datesOf({
      occurrences: await helpers.getSubscriptionOccurrences({ ...hundredDays, raw: true }),
      name: 'Insurance',
    });
    expect(insuranceDates).toEqual(
      [1, 2, 3, 4]
        .map((months) => toUtcDateString(addMonths(new Date(`${paidDay}T12:00:00Z`), months)))
        .filter((date) => date <= hundredDays.to),
    );
    expect((await helpers.getSubscriptionById({ id: insurance.id, raw: true })).nextExpectedDate).toBe(
      insuranceDates[0],
    );

    // No dueDate, so no open period: the first date is estimated from UTC today.
    await subscription({ name: 'Estimated', frequency: SUBSCRIPTION_FREQUENCIES.weekly, startDate: day({ days: 0 }) });
    // A zone whose calendar day differs from UTC's right now.
    const timezone = new Date().getUTCHours() >= 11 ? 'Pacific/Kiritimati' : 'Etc/GMT+12';
    await helpers.patchUserSettings({ patch: { timezone } });
    const localToday = toZonedDateString({ date: new Date(), timezone });
    expect(localToday).not.toBe(day({ days: 0 }));

    const local = await helpers.getSubscriptionOccurrences({ from: localToday, to: day({ days: 27 }), raw: true });
    expect(datesOf({ occurrences: local, name: 'Rent' })[0]).toBe(localToday);
    const utcToday = day({ days: 0 });
    expect(datesOf({ occurrences: local, name: 'Estimated' }).slice(0, 2)).toEqual([
      localToday > utcToday ? localToday : utcToday,
      day({ days: 7 }),
    ]);
  });
});
