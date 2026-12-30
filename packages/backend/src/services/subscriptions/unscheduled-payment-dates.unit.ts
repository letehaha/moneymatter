import { SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_INTERVAL_UNITS } from '@bt/shared/types';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { addDays as addDaysToDate, addMonths, format, parseISO } from 'date-fns';

jest.mock('@models/categories.model', () => ({ __esModule: true, default: {} }));
jest.mock('@models/subscription-periods.model', () => ({ __esModule: true, default: {} }));
jest.mock('@models/subscriptions.model', () => ({ __esModule: true, default: {} }));
jest.mock('@models/transactions.model', () => ({ __esModule: true, default: {} }));

import { paymentDatesInRange } from './get-upcoming-payments';
import { scheduleRuleOf } from './schedule-rule';
import { computeNextExpectedOccurrence } from './subscription-date.utils';

type ScheduledSubscription = Parameters<typeof paymentDatesInRange>[0]['subscription'];

const PROJECTED_COUNT = 4;

const addDays = ({ day, days }: { day: string; days: number }) =>
  format(addDaysToDate(parseISO(day), days), 'yyyy-MM-dd');

const eachDay = ({ from, to }: { from: string; to: string }) => {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays({ day, days: 1 })) days.push(day);
  return days;
};

/** `months` after `day`, on `day`'s own day of month, or the month's last day when the month is shorter. */
const addMonthsKeepingDay = ({ day, months }: { day: string; months: number }) =>
  format(addMonths(parseISO(day), months), 'yyyy-MM-dd');

type Step = { months: number } | { days: number };

interface Schedule {
  label: string;
  frequency: SUBSCRIPTION_FREQUENCIES;
  intervalUnit?: SUBSCRIPTION_INTERVAL_UNITS;
  intervalCount?: number;
  step: Step;
}

const { custom } = SUBSCRIPTION_FREQUENCIES;
const SCHEDULES: Schedule[] = [
  { label: 'weekly', frequency: SUBSCRIPTION_FREQUENCIES.weekly, step: { days: 7 } },
  { label: 'biweekly', frequency: SUBSCRIPTION_FREQUENCIES.biweekly, step: { days: 14 } },
  { label: 'monthly', frequency: SUBSCRIPTION_FREQUENCIES.monthly, step: { months: 1 } },
  { label: 'quarterly', frequency: SUBSCRIPTION_FREQUENCIES.quarterly, step: { months: 3 } },
  { label: 'semi-annual', frequency: SUBSCRIPTION_FREQUENCIES.semiAnnual, step: { months: 6 } },
  { label: 'annual', frequency: SUBSCRIPTION_FREQUENCIES.annual, step: { months: 12 } },
  {
    label: 'every 30 days',
    frequency: custom,
    intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.day,
    intervalCount: 30,
    step: { days: 30 },
  },
  {
    label: 'every 3 weeks',
    frequency: custom,
    intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.week,
    intervalCount: 3,
    step: { days: 21 },
  },
  {
    label: 'every 2 months',
    frequency: custom,
    intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.month,
    intervalCount: 2,
    step: { months: 2 },
  },
  {
    label: 'every 2 years',
    frequency: custom,
    intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.year,
    intervalCount: 2,
    step: { months: 24 },
  },
];

const stepFrom = ({ origin, step, count }: { origin: string; step: Step; count: number }) =>
  'months' in step
    ? addMonthsKeepingDay({ day: origin, months: step.months * count })
    : addDays({ day: origin, days: step.days * count });

/** The schedule's dates from `origin` on, each stepped from `origin` itself, kept while `keep` says so. */
const expectedDates = ({
  origin,
  step,
  keep,
}: {
  origin: string;
  step: Step;
  keep: (params: { date: string; count: number }) => boolean;
}) => {
  const dates: string[] = [];
  for (let count = 0; dates.length < PROJECTED_COUNT; count += 1) {
    const date = stepFrom({ origin, step, count });
    if (keep({ date, count })) dates.push(date);
  }
  return dates;
};

const unscheduled = ({
  schedule,
  startDate,
  paidDays,
}: {
  schedule: Schedule;
  startDate: string;
  paidDays: string[];
}): ScheduledSubscription =>
  ({
    startDate,
    dueDate: null,
    isActive: true,
    endDate: null,
    frequency: schedule.frequency,
    intervalUnit: schedule.intervalUnit ?? null,
    intervalCount: schedule.intervalCount ?? null,
    anchorDay: null,
    secondAnchorDay: null,
    weekendShift: null,
    transactions: paidDays.map((day) => ({ time: new Date(`${day}T11:30:00Z`) })),
    periods: [],
  }) as unknown as ScheduledSubscription;

/** What the forecast steps through, and what the list and `/upcoming` show as the next date, on `today`. */
const projectOn = ({
  subscription,
  today,
  until,
}: {
  subscription: ScheduledSubscription;
  today: string;
  until: string;
}) => {
  jest.setSystemTime(new Date(`${today}T12:00:00Z`));
  const dates = paymentDatesInRange({ subscription, from: '1900-01-01', until });
  const next = computeNextExpectedOccurrence({
    ...scheduleRuleOf({ subscription }),
    startDate: subscription.startDate,
    transactions: subscription.transactions,
  }).dueDate;
  return { dates, next };
};

/** The day after the last expected date, so the projection stops where the expectation does. */
const untilAfter = ({ dates }: { dates: string[] }) => addDays({ day: dates.at(-1)!, days: 1 });

beforeAll(() => {
  jest.useFakeTimers();
});
afterAll(() => {
  jest.useRealTimers();
});

// Spans a leap year, so every day of every month length is a payment day at least once.
const DAYS = eachDay({ from: '2027-01-01', to: '2028-12-31' });
// -1: the bank dated the row a day ahead. 0: paid this morning. 45: the next payment is late.
const DAYS_AFTER_PAYMENT = [-1, 0, 3, 27, 45];
// Start dates on another day than the payments: the payments alone decide the day.
const START_DATES = ['2026-08-01', '2026-01-31'];

describe('unscheduled subscription: payment dates follow the latest payment', () => {
  it.each(DAYS)('latest payment on %s', (paidDay) => {
    const actual: unknown[] = [];
    const expected: unknown[] = [];

    for (const schedule of SCHEDULES) {
      for (const startDate of START_DATES) {
        for (const offset of DAYS_AFTER_PAYMENT) {
          const today = addDays({ day: paidDay, days: offset });
          const after = paidDay > today ? paidDay : today;
          // Earlier payments on other days, listed around the latest, must not decide the day.
          const subscription = unscheduled({
            schedule,
            startDate,
            paidDays: [addDays({ day: paidDay, days: -33 }), paidDay, addDays({ day: paidDay, days: -66 })],
          });
          const dates = expectedDates({
            origin: paidDay,
            step: schedule.step,
            keep: ({ date, count }) => count > 0 && date > after,
          });

          const context = { schedule: schedule.label, startDate, today };
          actual.push({ ...context, ...projectOn({ subscription, today, until: untilAfter({ dates }) }) });
          expected.push({ ...context, dates, next: dates[0] });
        }
      }
    }

    expect(actual).toEqual(expected);
  });
});

describe('unscheduled subscription with no payments: dates follow the start date', () => {
  // -10: starts in the future. 0: starts today. 400: started over a year ago.
  const DAYS_AFTER_START = [-10, 0, 3, 45, 400];

  it.each(DAYS)('started on %s', (startDate) => {
    const actual: unknown[] = [];
    const expected: unknown[] = [];

    for (const schedule of SCHEDULES) {
      for (const offset of DAYS_AFTER_START) {
        const today = addDays({ day: startDate, days: offset });
        const subscription = unscheduled({ schedule, startDate, paidDays: [] });
        const dates = expectedDates({
          origin: startDate,
          step: schedule.step,
          keep: ({ date, count }) => (count === 0 ? date >= today : date > today),
        });

        const context = { schedule: schedule.label, today };
        actual.push({ ...context, ...projectOn({ subscription, today, until: untilAfter({ dates }) }) });
        expected.push({ ...context, dates, next: dates[0] });
      }
    }

    expect(actual).toEqual(expected);
  });
});

const MONTHLY = SCHEDULES.find(({ label }) => label === 'monthly')!;

describe('reported cases', () => {
  it('paid on the 30th, created on Aug 1, viewed Dec 29: one payment a month, on the 30th', () => {
    const subscription = unscheduled({
      schedule: MONTHLY,
      startDate: '2026-08-01',
      paidDays: ['2026-10-30', '2026-11-30'],
    });

    expect(projectOn({ subscription, today: '2026-12-29', until: '2027-04-01' })).toEqual({
      dates: ['2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30'],
      next: '2026-12-30',
    });
  });

  it('a scheduled subscription keeps its stored day, whatever day it was paid on', () => {
    const subscription = {
      ...unscheduled({
        schedule: MONTHLY,
        startDate: '2026-08-31',
        paidDays: ['2026-12-12'],
      }),
      dueDate: '2027-01-31',
      anchorDay: 31,
      periods: [{ dueDate: '2027-01-31', nominalDueDate: null }],
    } as unknown as ScheduledSubscription;

    expect(projectOn({ subscription, today: '2027-01-20', until: '2027-05-01' }).dates).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });
});
