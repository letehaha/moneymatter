import { parseISO } from 'date-fns';
import { describe, expect, it } from 'vitest';

import { getClosedDate, getLoanDurationParts, getMonthsEarly } from './paid-off-stats';

describe('getLoanDurationParts', () => {
  it('splits a whole-year span into years and zero months', () => {
    const result = getLoanDurationParts({ start: new Date(2020, 0, 1), end: new Date(2024, 0, 1) });
    expect(result).toEqual({ totalMonths: 48, years: 4, months: 0 });
  });

  it('splits a mixed span into years and months', () => {
    // 2020-03 → 2024-07 = 52 months = 4 yrs 4 mo.
    const result = getLoanDurationParts({ start: new Date(2020, 2, 10), end: new Date(2024, 6, 20) });
    expect(result).toEqual({ totalMonths: 52, years: 4, months: 4 });
  });

  it('floors a same-month span at zero', () => {
    const result = getLoanDurationParts({ start: new Date(2024, 5, 1), end: new Date(2024, 5, 28) });
    expect(result).toEqual({ totalMonths: 0, years: 0, months: 0 });
  });

  it('never returns negative months when end precedes start', () => {
    const result = getLoanDurationParts({ start: new Date(2024, 5, 1), end: new Date(2023, 5, 1) });
    expect(result).toEqual({ totalMonths: 0, years: 0, months: 0 });
  });
});

describe('getMonthsEarly', () => {
  it('reports how many months before the contractual end the loan closed', () => {
    // Start 2020-01, 60-month term → scheduled end 2025-01. Closed 2024-01 → 12 months early.
    const result = getMonthsEarly({
      startDate: new Date(2020, 0, 1),
      termMonths: 60,
      closedDate: new Date(2024, 0, 1),
    });
    expect(result).toBe(12);
  });

  it('returns 0 when the loan closed on or after schedule', () => {
    expect(getMonthsEarly({ startDate: new Date(2020, 0, 1), termMonths: 48, closedDate: new Date(2024, 0, 1) })).toBe(
      0,
    );
    expect(getMonthsEarly({ startDate: new Date(2020, 0, 1), termMonths: 48, closedDate: new Date(2025, 0, 1) })).toBe(
      0,
    );
  });

  it('returns null when the loan has no usable term', () => {
    expect(
      getMonthsEarly({ startDate: new Date(2020, 0, 1), termMonths: null, closedDate: new Date(2024, 0, 1) }),
    ).toBeNull();
    expect(
      getMonthsEarly({ startDate: new Date(2020, 0, 1), termMonths: 0, closedDate: new Date(2024, 0, 1) }),
    ).toBeNull();
  });
});

describe('getClosedDate', () => {
  it('returns null when there is no paid_off event', () => {
    expect(getClosedDate({ events: [{ type: 'note', at: '2024-01-10T00:00:00.000Z', text: 'hi' }] })).toBeNull();
  });

  it('returns the last paid_off event after a reopen-then-repay', () => {
    const result = getClosedDate({
      events: [
        { type: 'paid_off', at: '2023-05-01T00:00:00.000Z' },
        { type: 'note', at: '2023-06-01T00:00:00.000Z', text: 'reopened' },
        { type: 'paid_off', at: '2024-02-15T00:00:00.000Z' },
      ],
    });
    expect(result).toEqual(parseISO('2024-02-15T00:00:00.000Z'));
  });
});
