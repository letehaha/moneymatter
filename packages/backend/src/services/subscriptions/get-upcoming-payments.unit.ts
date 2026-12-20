import { SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_WEEKEND_SHIFTS } from '@bt/shared/types';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';

jest.mock('@models/categories.model', () => ({ __esModule: true, default: {} }));
jest.mock('@models/subscription-periods.model', () => ({ __esModule: true, default: {} }));
jest.mock('@models/subscriptions.model', () => ({ __esModule: true, default: {} }));
jest.mock('@models/transactions.model', () => ({ __esModule: true, default: {} }));

import { paymentDatesInRange, scheduleDatesInRange } from './get-upcoming-payments';

const monthly = ({ dueDate, endDate = null }: { dueDate: string; endDate?: string | null }) => ({
  startDate: dueDate,
  dueDate,
  anchorDay: null,
  secondAnchorDay: null,
  weekendShift: null,
  endDate,
  frequency: SUBSCRIPTION_FREQUENCIES.monthly,
  intervalUnit: null,
  intervalCount: null,
});

describe('scheduleDatesInRange', () => {
  it('includes a date equal to `from` and excludes one equal to `until`', () => {
    expect(
      scheduleDatesInRange({
        subscription: monthly({ dueDate: '2026-11-01' }),
        from: '2026-11-01',
        until: '2026-12-01',
      }),
    ).toEqual(['2026-11-01']);
  });

  it('steps from an old due date and keeps the occurrences already past', () => {
    expect(
      scheduleDatesInRange({
        subscription: monthly({ dueDate: '2026-01-10' }),
        from: '2026-09-01',
        until: '2026-12-01',
      }),
    ).toEqual(['2026-09-10', '2026-10-10', '2026-11-10']);
  });

  it('stops at the end date', () => {
    expect(
      scheduleDatesInRange({
        subscription: monthly({ dueDate: '2026-01-10', endDate: '2026-10-10' }),
        from: '2026-09-01',
        until: '2026-12-01',
      }),
    ).toEqual(['2026-09-10', '2026-10-10']);
  });
});

describe('paymentDatesInRange', () => {
  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2027-01-20T12:00:00Z'));
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  // Jan 31 2027 is a Sunday that moves to Monday Feb 1; Feb 28 is a Sunday that moves to Mar 1.
  const semiMonthly = ({
    dueDate,
    periods,
  }: {
    dueDate: string | null;
    periods: Array<{ dueDate: string; nominalDueDate: string | null }>;
  }) =>
    ({
      startDate: '2027-01-25',
      dueDate,
      isActive: true,
      endDate: null,
      frequency: SUBSCRIPTION_FREQUENCIES.semiMonthly,
      intervalUnit: null,
      intervalCount: null,
      anchorDay: 15,
      secondAnchorDay: 31,
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.after,
      transactions: [],
      periods,
    }) as unknown as Parameters<typeof paymentDatesInRange>[0]['subscription'];

  it('steps an estimate from its schedule date, keeping an occurrence moved into the next month', () => {
    expect(
      paymentDatesInRange({
        subscription: semiMonthly({ dueDate: null, periods: [] }),
        from: '2027-01-01',
        until: '2027-03-01',
      }),
    ).toEqual(['2027-02-01', '2027-02-15']);
  });

  it('steps from the open period schedule date', () => {
    expect(
      paymentDatesInRange({
        subscription: semiMonthly({
          dueDate: '2027-01-31',
          periods: [{ dueDate: '2027-02-01', nominalDueDate: '2027-01-31' }],
        }),
        from: '2027-01-01',
        until: '2027-03-01',
      }),
    ).toEqual(['2027-02-01', '2027-02-15']);
  });

  it('puts a period moved by hand on its own due date, and later payments on the schedule', () => {
    expect(
      paymentDatesInRange({
        subscription: semiMonthly({
          dueDate: '2027-01-31',
          periods: [{ dueDate: '2027-01-27', nominalDueDate: '2027-01-31' }],
        }),
        from: '2027-01-01',
        until: '2027-03-01',
      }),
    ).toEqual(['2027-01-27', '2027-02-15']);
  });
});
