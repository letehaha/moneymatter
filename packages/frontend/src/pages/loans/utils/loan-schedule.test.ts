import { describe, expect, it } from 'vitest';

import { buildScheduleSeries, nextPaymentDate, scheduleGap } from './loan-schedule';

const START = new Date(2021, 2, 1);
const TERMS = { originalPrincipal: 240_000, interestRate: 4.625, termMonths: 360, startDate: START, decimals: 2 };

describe('buildScheduleSeries', () => {
  it('amortizes the original principal to zero over the term', () => {
    const series = buildScheduleSeries(TERMS)!;

    expect(series[0]!.balance).toBe(240_000);
    // The rounded minimum payment can leave a remainder for one extra month.
    expect([361, 362]).toContain(series.length);
    expect(series.at(-1)!.balance).toBe(0);
  });

  it('is null without a term', () => {
    expect(buildScheduleSeries({ ...TERMS, termMonths: null })).toBeNull();
  });
});

describe('scheduleGap', () => {
  const schedule = buildScheduleSeries(TERMS);
  const today = new Date(2026, 11, 9);

  it('is positive when the balance is below the schedule', () => {
    const gap = scheduleGap({
      schedule,
      startDate: START,
      today,
      outstanding: 186_420.55,
      originalPrincipal: 240_000,
    })!;

    expect(gap).toBeGreaterThan(29_000);
    expect(gap).toBeLessThan(30_000);
  });

  it('is negative when the balance is above the schedule', () => {
    const gap = scheduleGap({ schedule, startDate: START, today, outstanding: 230_000, originalPrincipal: 240_000 })!;

    expect(gap).toBeLessThan(0);
  });

  it('is null when the lines are too close to tell apart', () => {
    const onSchedule = schedule![69]!.balance + 100;

    expect(
      scheduleGap({ schedule, startDate: START, today, outstanding: onSchedule, originalPrincipal: 240_000 }),
    ).toBeNull();
  });

  it('is null without a schedule', () => {
    expect(
      scheduleGap({ schedule: null, startDate: START, today, outstanding: 1, originalPrincipal: 240_000 }),
    ).toBeNull();
  });
});

describe('nextPaymentDate', () => {
  it('is this month when the day is still ahead', () => {
    expect(nextPaymentDate({ paymentDayOfMonth: 15, today: new Date(2026, 11, 9) })).toEqual(new Date(2026, 11, 15));
  });

  it('is today when today is the payment day', () => {
    expect(nextPaymentDate({ paymentDayOfMonth: 9, today: new Date(2026, 11, 9, 18) })).toEqual(new Date(2026, 11, 9));
  });

  it('rolls into next month once the day has passed', () => {
    expect(nextPaymentDate({ paymentDayOfMonth: 1, today: new Date(2026, 11, 9) })).toEqual(new Date(2027, 0, 1));
  });

  it('clamps a day past the end of a short month', () => {
    expect(nextPaymentDate({ paymentDayOfMonth: 31, today: new Date(2027, 1, 3) })).toEqual(new Date(2027, 1, 28));
  });

  it('is null without a payment day', () => {
    expect(nextPaymentDate({ paymentDayOfMonth: null, today: new Date(2026, 11, 9) })).toBeNull();
  });
});
