import { describe, expect, it } from 'vitest';

import { isPastForwardLimit, lastNavigableDayKey } from './calendar-navigation';

describe('lastNavigableDayKey', () => {
  it('is the end of the month 12 months ahead', () => {
    expect(lastNavigableDayKey({ todayKey: '2026-12-21' })).toBe('2027-12-31');
    expect(lastNavigableDayKey({ todayKey: '2027-02-28' })).toBe('2028-02-29');
  });
});

describe('isPastForwardLimit', () => {
  it('allows stepping up to the month 12 months ahead and blocks anything after it', () => {
    const base = { todayKey: '2026-12-21', selectedDayKey: '2026-12-21', isWeekGrid: false };
    expect(isPastForwardLimit({ ...base, visibleMonth: new Date(2027, 10, 1) })).toBe(false);
    expect(isPastForwardLimit({ ...base, visibleMonth: new Date(2027, 11, 1) })).toBe(true);

    const week = { todayKey: '2026-12-21', visibleMonth: new Date(2027, 11, 1), isWeekGrid: true };
    expect(isPastForwardLimit({ ...week, selectedDayKey: '2027-12-24' })).toBe(false);
    expect(isPastForwardLimit({ ...week, selectedDayKey: '2027-12-25' })).toBe(true);

    const endOfJanuary = { todayKey: '2027-01-31', selectedDayKey: '2027-01-31', isWeekGrid: false };
    expect(isPastForwardLimit({ ...endOfJanuary, visibleMonth: new Date(2027, 11, 1) })).toBe(false);
    expect(isPastForwardLimit({ ...endOfJanuary, visibleMonth: new Date(2028, 0, 1) })).toBe(true);
  });
});
