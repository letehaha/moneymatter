import {
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_PERIOD_STATUSES,
  SUBSCRIPTION_WEEKEND_SHIFTS,
  type RecordId,
} from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { canPayOnLastDay, getMovedFrom, getPeriodMoveWindow, previewScheduleDates } from './period-schedule';

const { upcoming, paid } = SUBSCRIPTION_PERIOD_STATUSES;
const { before, after } = SUBSCRIPTION_WEEKEND_SHIFTS;
const now = new Date(2026, 11, 20, 12);

const period = ({
  id = 'open',
  dueDate,
  nominalDueDate = null,
  status = upcoming,
}: {
  id?: string;
  dueDate: string;
  nominalDueDate?: string | null;
  status?: SUBSCRIPTION_PERIOD_STATUSES;
}) => ({ id: id as RecordId, dueDate, nominalDueDate, status });

const monthly = {
  frequency: SUBSCRIPTION_FREQUENCIES.monthly,
  intervalUnit: null,
  intervalCount: null,
  anchorDay: 31,
  secondAnchorDay: null,
  weekendShift: before as SUBSCRIPTION_WEEKEND_SHIFTS | null,
  endDate: null as string | null,
  maxOccurrences: null as number | null,
};

describe('getPeriodMoveWindow', () => {
  // Jan 31 2027 is a Sunday, so the payment after Dec 31 is due on Fri Jan 29.
  const open = period({ dueDate: '2026-12-31' });
  const november = period({ id: 'nov', dueDate: '2026-11-30', status: paid });

  it('runs from today to the day before the next payment', () => {
    const subscription = { ...monthly, periods: [november, open] };
    expect(getPeriodMoveWindow({ subscription, period: open, now })).toEqual({
      planned: '2026-12-31',
      next: '2027-01-29',
      min: '2026-12-20',
      max: '2027-01-28',
    });
  });

  it('starts after a payment settled ahead of its date', () => {
    const january = period({ dueDate: '2027-01-29', nominalDueDate: '2027-01-31' });
    const subscription = { ...monthly, periods: [{ ...open, id: 'dec' as RecordId, status: paid }, january] };
    expect(getPeriodMoveWindow({ subscription, period: january, now }).min).toBe('2027-01-01');
  });

  it('has no next payment on the last one, and stops at the end date', () => {
    const capped = { ...monthly, maxOccurrences: 2, periods: [november, open] };
    expect(getPeriodMoveWindow({ subscription: capped, period: open, now }).next).toBeNull();

    const ending = { ...monthly, endDate: '2027-01-10', periods: [open] };
    expect(getPeriodMoveWindow({ subscription: ending, period: open, now })).toMatchObject({
      next: null,
      max: '2027-01-10',
    });
  });
});

describe('getMovedFrom', () => {
  it('names the planned date of a moved period, weekend move included', () => {
    const moved = period({ dueDate: '2027-01-20', nominalDueDate: '2027-01-31' });
    expect(getMovedFrom({ period: moved, weekendShift: before })).toBe('2027-01-29');
    expect(getMovedFrom({ period: moved, weekendShift: null })).toBe('2027-01-31');
  });

  it('ignores the weekend move itself', () => {
    const shifted = period({ dueDate: '2027-01-29', nominalDueDate: '2027-01-31' });
    expect(getMovedFrom({ period: shifted, weekendShift: before })).toBeNull();
  });

  it('does not flag a paid period whose weekend setting changed later', () => {
    const shifted = period({ dueDate: '2027-01-29', nominalDueDate: '2027-01-31', status: paid });
    expect(getMovedFrom({ period: shifted, weekendShift: after })).toBeNull();
    const onSunday = period({ dueDate: '2027-01-31', status: paid });
    expect(getMovedFrom({ period: onSunday, weekendShift: before })).toBeNull();
  });
});

describe('canPayOnLastDay', () => {
  it('asks only when a month-stepping schedule starts on the end of a short month', () => {
    const feb28 = new Date(2027, 1, 28);
    expect(canPayOnLastDay({ rule: monthly, dueDate: feb28 })).toBe(true);
    expect(canPayOnLastDay({ rule: monthly, dueDate: new Date(2027, 0, 31) })).toBe(false);
    expect(canPayOnLastDay({ rule: monthly, dueDate: new Date(2028, 1, 28) })).toBe(false);
    expect(canPayOnLastDay({ rule: { frequency: SUBSCRIPTION_FREQUENCIES.weekly }, dueDate: feb28 })).toBe(false);
    expect(canPayOnLastDay({ rule: { frequency: SUBSCRIPTION_FREQUENCIES.custom }, dueDate: feb28 })).toBe(false);
  });
});

describe('previewScheduleDates', () => {
  const stored = { ...monthly, dueDate: '2027-02-28', periods: [] as ReturnType<typeof period>[] };
  const base = { dueDate: new Date(2027, 1, 28), endDate: null, maxOccurrences: null, subscription: stored, now };

  it('shows how the last day differs from the 28th', () => {
    expect(previewScheduleDates({ ...base, rule: monthly })).toEqual(['2027-02-26', '2027-03-31', '2027-04-30']);
    expect(previewScheduleDates({ ...base, rule: { ...monthly, anchorDay: 28, weekendShift: null } })).toEqual([
      '2027-02-28',
      '2027-03-28',
      '2027-04-28',
    ]);
  });

  it('skips settled dates and stops at the cap or the end date', () => {
    const periods = [period({ dueDate: '2027-02-26', nominalDueDate: '2027-02-28', status: paid })];
    const subscription = { ...stored, periods };
    expect(previewScheduleDates({ ...base, rule: monthly, subscription, maxOccurrences: 2 })).toEqual(['2027-03-31']);
    expect(previewScheduleDates({ ...base, rule: monthly, endDate: new Date(2027, 2, 31) })).toEqual([
      '2027-02-26',
      '2027-03-31',
    ]);
  });

  it('continues from the open payment, not from the first date', () => {
    const december = period({ id: 'dec', dueDate: '2026-12-23', nominalDueDate: '2026-12-31', status: paid });
    const january = period({ dueDate: '2027-01-29', nominalDueDate: '2027-01-31' });
    const subscription = { ...monthly, dueDate: '2026-12-31', periods: [december, january] };
    const unchanged = { ...base, dueDate: new Date(2026, 11, 31), subscription, rule: monthly };
    expect(previewScheduleDates(unchanged)).toEqual(['2027-01-29', '2027-02-26', '2027-03-31']);
    expect(previewScheduleDates({ ...unchanged, rule: { ...monthly, weekendShift: null } })).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
    const quarterly = { ...monthly, frequency: SUBSCRIPTION_FREQUENCIES.quarterly };
    expect(previewScheduleDates({ ...unchanged, rule: quarterly })).toEqual(['2027-01-29', '2027-04-30', '2027-07-30']);

    const moved = { ...subscription, periods: [december, { ...january, dueDate: '2027-01-11' }] };
    expect(previewScheduleDates({ ...unchanged, subscription: moved })[0]).toBe('2027-01-11');
  });

  it('keeps a rescheduled payment when the last day is turned on', () => {
    const subscription = {
      ...monthly,
      anchorDay: 30,
      weekendShift: null,
      dueDate: '2027-04-30',
      periods: [period({ id: 'jan', dueDate: '2027-01-15', status: paid }), period({ dueDate: '2027-04-30' })],
    };
    expect(
      previewScheduleDates({
        ...base,
        dueDate: new Date(2027, 3, 30),
        subscription,
        rule: { ...monthly, weekendShift: null },
      }),
    ).toEqual(['2027-04-30', '2027-05-31', '2027-06-30']);
  });

  it('returns nothing for a half-filled form', () => {
    const custom = { frequency: SUBSCRIPTION_FREQUENCIES.custom };
    expect(previewScheduleDates({ ...base, rule: custom })).toEqual([]);
    // A fractional step never advances the date, so it would loop forever.
    const half = { ...custom, intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.day, intervalCount: 0.5 };
    expect(previewScheduleDates({ ...base, rule: half })).toEqual([]);
    expect(previewScheduleDates({ ...base, rule: monthly, dueDate: null })).toEqual([]);
  });
});
