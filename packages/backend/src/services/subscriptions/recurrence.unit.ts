import {
  type ScheduleRule,
  addRecurrenceStep,
  nextNominalDate,
  anchorDayFitsDate,
  isPeriodMoveAllowed,
  nextScheduledDate,
  nominalDateOnOrAfter,
  normalizeRecurrence,
  resolveRecurrenceStep,
  periodMoveWindow,
  scheduledDates,
  shiftOffWeekend,
} from '@bt/shared/subscriptions/recurrence';
import { SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_INTERVAL_UNITS, SUBSCRIPTION_WEEKEND_SHIFTS } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';

const { day, week, month, year } = SUBSCRIPTION_INTERVAL_UNITS;

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

describe('resolveRecurrenceStep', () => {
  it.each([
    [SUBSCRIPTION_FREQUENCIES.weekly, { unit: week, count: 1 }],
    [SUBSCRIPTION_FREQUENCIES.biweekly, { unit: week, count: 2 }],
    [SUBSCRIPTION_FREQUENCIES.monthly, { unit: month, count: 1 }],
    [SUBSCRIPTION_FREQUENCIES.quarterly, { unit: month, count: 3 }],
    [SUBSCRIPTION_FREQUENCIES.semiAnnual, { unit: month, count: 6 }],
    [SUBSCRIPTION_FREQUENCIES.annual, { unit: year, count: 1 }],
  ])('maps the %s preset to its fixed step', (frequency, step) => {
    expect(resolveRecurrenceStep({ frequency, intervalUnit: null, intervalCount: null })).toEqual(step);
  });

  it('ignores a stray step on a preset', () => {
    expect(
      resolveRecurrenceStep({ frequency: SUBSCRIPTION_FREQUENCIES.monthly, intervalUnit: day, intervalCount: 30 }),
    ).toEqual({ unit: month, count: 1 });
  });

  it('reads the step of a custom frequency', () => {
    expect(
      resolveRecurrenceStep({ frequency: SUBSCRIPTION_FREQUENCIES.custom, intervalUnit: day, intervalCount: 30 }),
    ).toEqual({ unit: day, count: 30 });
  });

  it('throws for a custom frequency without a step', () => {
    expect(() =>
      resolveRecurrenceStep({ frequency: SUBSCRIPTION_FREQUENCIES.custom, intervalUnit: null, intervalCount: null }),
    ).toThrow();
    expect(() =>
      resolveRecurrenceStep({ frequency: SUBSCRIPTION_FREQUENCIES.custom, intervalUnit: day, intervalCount: null }),
    ).toThrow();
  });
});

describe('normalizeRecurrence', () => {
  it.each([
    [week, 1, SUBSCRIPTION_FREQUENCIES.weekly],
    [day, 7, SUBSCRIPTION_FREQUENCIES.weekly],
    [week, 2, SUBSCRIPTION_FREQUENCIES.biweekly],
    [day, 14, SUBSCRIPTION_FREQUENCIES.biweekly],
    [month, 1, SUBSCRIPTION_FREQUENCIES.monthly],
    [month, 3, SUBSCRIPTION_FREQUENCIES.quarterly],
    [month, 6, SUBSCRIPTION_FREQUENCIES.semiAnnual],
    [month, 12, SUBSCRIPTION_FREQUENCIES.annual],
    [year, 1, SUBSCRIPTION_FREQUENCIES.annual],
  ])('folds a custom %s×%i into the %s preset', (intervalUnit, intervalCount, frequency) => {
    expect(normalizeRecurrence({ frequency: SUBSCRIPTION_FREQUENCIES.custom, intervalUnit, intervalCount })).toEqual({
      frequency,
      intervalUnit: null,
      intervalCount: null,
    });
  });

  it.each([
    [day, 28],
    [day, 30],
    [month, 2],
    [week, 3],
    [year, 2],
  ])('keeps a custom %s×%i as typed', (intervalUnit, intervalCount) => {
    expect(normalizeRecurrence({ frequency: SUBSCRIPTION_FREQUENCIES.custom, intervalUnit, intervalCount })).toEqual({
      frequency: SUBSCRIPTION_FREQUENCIES.custom,
      intervalUnit,
      intervalCount,
    });
  });

  it('clears the step for a preset', () => {
    expect(
      normalizeRecurrence({ frequency: SUBSCRIPTION_FREQUENCIES.quarterly, intervalUnit: day, intervalCount: 30 }),
    ).toEqual({ frequency: SUBSCRIPTION_FREQUENCIES.quarterly, intervalUnit: null, intervalCount: null });
  });

  it('leaves a custom frequency without a step for the caller to refuse', () => {
    expect(
      normalizeRecurrence({ frequency: SUBSCRIPTION_FREQUENCIES.custom, intervalUnit: null, intervalCount: null }),
    ).toEqual({ frequency: SUBSCRIPTION_FREQUENCIES.custom, intervalUnit: null, intervalCount: null });
  });
});

describe('addRecurrenceStep', () => {
  it('adds N days for a day step', () => {
    expect(isoDay(addRecurrenceStep({ date: utc('2026-01-15'), step: { unit: day, count: 30 } }))).toBe('2026-02-14');
  });

  it('adds 7N days for a week step', () => {
    expect(isoDay(addRecurrenceStep({ date: utc('2026-12-20'), step: { unit: week, count: 3 } }))).toBe('2027-01-10');
  });

  it('adds N months for a month step, clamping to the end of a shorter month', () => {
    expect(isoDay(addRecurrenceStep({ date: utc('2026-06-15'), step: { unit: month, count: 2 } }))).toBe('2026-08-15');
    expect(isoDay(addRecurrenceStep({ date: utc('2025-12-31'), step: { unit: month, count: 2 } }))).toBe('2026-02-28');
  });

  it('keeps the anchor day across month steps: Jan 31 → Mar 31 → May 31 every two months', () => {
    const step = { unit: month, count: 2 };
    const march = addRecurrenceStep({ date: utc('2026-01-31'), step, anchorDay: 31 });
    const may = addRecurrenceStep({ date: march, step, anchorDay: 31 });
    expect([isoDay(march), isoDay(may)]).toEqual(['2026-03-31', '2026-05-31']);
  });

  it('clamps to Apr 30 and returns to the 31st on the next step', () => {
    const step = { unit: month, count: 3 };
    const april = addRecurrenceStep({ date: utc('2026-01-31'), step, anchorDay: 31 });
    const july = addRecurrenceStep({ date: april, step, anchorDay: 31 });
    expect([isoDay(april), isoDay(july)]).toEqual(['2026-04-30', '2026-07-31']);
  });

  it('adds N years for a year step, Feb 29 clamping in a common year and returning with the anchor', () => {
    const step = { unit: year, count: 2 };
    expect(isoDay(addRecurrenceStep({ date: utc('2024-02-29'), step }))).toBe('2026-02-28');
    const common = addRecurrenceStep({ date: utc('2024-02-29'), step: { unit: year, count: 1 }, anchorDay: 29 });
    expect(isoDay(common)).toBe('2025-02-28');
    expect(isoDay(addRecurrenceStep({ date: utc('2026-02-28'), step, anchorDay: 29 }))).toBe('2028-02-29');
  });

  it('keeps the time of day', () => {
    const result = addRecurrenceStep({ date: new Date('2026-03-10T14:30:00Z'), step: { unit: day, count: 30 } });
    expect(result.toISOString()).toBe('2026-04-09T14:30:00.000Z');
  });

  it('does not mutate the input date', () => {
    const date = utc('2026-01-31');
    addRecurrenceStep({ date, step: { unit: month, count: 1 } });
    expect(isoDay(date)).toBe('2026-01-31');
  });
});

// 2027: Jan 15 Fri, Jan 30 Sat, Jan 31 Sun, Feb 15 Mon, Feb 28 Sun, Mar 15 Mon, Mar 31 Wed.
const payday = (weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS | null = null): ScheduleRule => ({
  frequency: SUBSCRIPTION_FREQUENCIES.semiMonthly,
  anchorDay: 15,
  secondAnchorDay: 31,
  weekendShift,
});

const take = ({ rule, origin, count }: { rule: ScheduleRule; origin: string; count: number }) => {
  const dates: string[] = [];
  for (const { dueDate } of scheduledDates({ rule, origin })) {
    dates.push(dueDate);
    if (dates.length === count) break;
  }
  return dates;
};

describe('semi-monthly schedule', () => {
  it('alternates the two days, the last day clamped to each month', () => {
    expect(nextNominalDate({ rule: payday(), date: '2027-01-15' })).toBe('2027-01-31');
    expect(nextNominalDate({ rule: payday(), date: '2027-01-31' })).toBe('2027-02-15');
    expect(nextNominalDate({ rule: payday(), date: '2027-02-15' })).toBe('2027-02-28');
    expect(nextNominalDate({ rule: payday(), date: '2028-02-15' })).toBe('2028-02-29');
    expect(nextNominalDate({ rule: payday(), date: '2027-02-28' })).toBe('2027-03-15');
  });

  it('reads the two days in either order', () => {
    const swapped = { ...payday(), anchorDay: 31, secondAnchorDay: 15 };
    expect(nextNominalDate({ rule: swapped, date: '2027-01-15' })).toBe('2027-01-31');
    expect(nextNominalDate({ rule: swapped, date: '2027-01-31' })).toBe('2027-02-15');
  });

  it('snaps a start date onto the next of its days, a clamped last day included', () => {
    expect(nominalDateOnOrAfter({ rule: payday(), date: '2026-11-30' })).toBe('2026-11-30');
    expect(nominalDateOnOrAfter({ rule: payday(), date: '2026-11-16' })).toBe('2026-11-30');
    expect(nominalDateOnOrAfter({ rule: payday(), date: '2026-12-01' })).toBe('2026-12-15');
    expect(nominalDateOnOrAfter({ rule: { frequency: SUBSCRIPTION_FREQUENCIES.monthly }, date: '2026-12-01' })).toBe(
      '2026-12-01',
    );
  });

  it('throws without both days', () => {
    expect(() => nextNominalDate({ rule: { ...payday(), secondAnchorDay: null }, date: '2027-01-15' })).toThrow();
    expect(() => scheduledDates({ rule: { ...payday(), anchorDay: null }, origin: '2027-01-10' }).next()).toThrow();
  });
});

describe('shiftOffWeekend', () => {
  const { before, after } = SUBSCRIPTION_WEEKEND_SHIFTS;

  it('moves Saturday and Sunday to the Friday before or the Monday after', () => {
    expect(shiftOffWeekend({ date: '2027-01-30', shift: before })).toBe('2027-01-29');
    expect(shiftOffWeekend({ date: '2027-01-31', shift: before })).toBe('2027-01-29');
    expect(shiftOffWeekend({ date: '2027-01-30', shift: after })).toBe('2027-02-01');
    expect(shiftOffWeekend({ date: '2027-01-31', shift: after })).toBe('2027-02-01');
  });

  it('keeps weekdays, and every date when no shift is set', () => {
    expect(shiftOffWeekend({ date: '2027-01-29', shift: before })).toBe('2027-01-29');
    expect(shiftOffWeekend({ date: '2027-01-31', shift: null })).toBe('2027-01-31');
  });
});

describe('scheduled dates with a weekend move', () => {
  it('lists the paychecks of a 15th + last day schedule moved to Friday', () => {
    expect(take({ rule: payday(SUBSCRIPTION_WEEKEND_SHIFTS.before), origin: '2027-01-10', count: 6 })).toEqual([
      '2027-01-15',
      '2027-01-29',
      '2027-02-15',
      '2027-02-26',
      '2027-03-15',
      '2027-03-31',
    ]);
  });

  it('steps from the schedule date, so a moved month-end never drags the anchor', () => {
    const monthly: ScheduleRule = {
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      anchorDay: 31,
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
    };
    expect(take({ rule: monthly, origin: '2027-01-31', count: 3 })).toEqual(['2027-01-29', '2027-02-26', '2027-03-31']);
  });

  it('does not reopen a paycheck paid on its moved date after the move is turned off', () => {
    // Sun 31 Jan was paid on Fri 29 Jan; with the move off, the next paycheck is 15 Feb, not 31 Jan.
    expect(nextScheduledDate({ rule: payday(), nominal: '2027-01-31', after: '2027-01-29' })).toEqual({
      nominal: '2027-02-15',
      dueDate: '2027-02-15',
    });
  });

  it('counts two schedule dates moved onto the same Friday once', () => {
    const daily: ScheduleRule = {
      frequency: SUBSCRIPTION_FREQUENCIES.custom,
      intervalUnit: day,
      intervalCount: 1,
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
    };
    expect(take({ rule: daily, origin: '2027-01-28', count: 3 })).toEqual(['2027-01-28', '2027-01-29', '2027-02-01']);
    // Friday's payment stands for the weekend's too, also when it was moved to Thursday.
    expect(nextScheduledDate({ rule: daily, nominal: '2027-01-29', after: '2027-01-28' }).dueDate).toBe('2027-02-01');
  });
});

describe('anchorDayFitsDate', () => {
  it('takes the same day, or a later one that a short month clamps', () => {
    expect(anchorDayFitsDate({ anchorDay: 28, date: '2027-02-28' })).toBe(true);
    expect(anchorDayFitsDate({ anchorDay: 31, date: '2027-02-28' })).toBe(true);
    expect(anchorDayFitsDate({ anchorDay: 31, date: '2028-02-28' })).toBe(false);
    expect(anchorDayFitsDate({ anchorDay: 15, date: '2027-02-28' })).toBe(false);
    expect(anchorDayFitsDate({ anchorDay: 30, date: '2027-02-28' })).toBe(false);
  });
});

describe('periodMoveWindow', () => {
  const rule: ScheduleRule = {
    frequency: SUBSCRIPTION_FREQUENCIES.monthly,
    anchorDay: 31,
    weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
  };

  it('spans today to the day before the next payment', () => {
    const window = periodMoveWindow({ rule, nominal: '2026-12-31', today: '2026-12-20' });
    expect(window).toEqual({ planned: '2026-12-31', next: '2027-01-29', min: '2026-12-20', max: '2027-01-28' });
    expect(isPeriodMoveAllowed({ window, date: '2026-12-20' })).toBe(true);
    expect(isPeriodMoveAllowed({ window, date: '2026-12-19' })).toBe(false);
    expect(isPeriodMoveAllowed({ window, date: '2027-01-29' })).toBe(false);
  });

  it('leaves only the planned date to a payment overdue past the next one', () => {
    const window = periodMoveWindow({ rule, nominal: '2026-12-31', today: '2027-03-01' });
    expect(window.min > window.max).toBe(true);
    expect(isPeriodMoveAllowed({ window, date: '2026-12-31' })).toBe(true);
    expect(isPeriodMoveAllowed({ window, date: '2027-03-01' })).toBe(false);
  });
});
