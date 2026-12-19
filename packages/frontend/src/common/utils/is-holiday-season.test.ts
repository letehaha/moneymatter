import { describe, expect, it } from 'vitest';

import { isHolidaySeason } from './is-holiday-season';

describe('isHolidaySeason', () => {
  it.each([
    { label: 'Dec 14', date: new Date(2026, 11, 14, 23, 59), expected: false },
    { label: 'Dec 15', date: new Date(2026, 11, 15), expected: true },
    { label: 'Dec 31', date: new Date(2026, 11, 31, 23, 59), expected: true },
    { label: 'Jan 1', date: new Date(2027, 0, 1), expected: true },
    { label: 'Jan 7', date: new Date(2027, 0, 7, 23, 59), expected: true },
    { label: 'Jan 8', date: new Date(2027, 0, 8), expected: false },
    { label: 'Jan 20', date: new Date(2027, 0, 20), expected: false },
    { label: 'Jul 1', date: new Date(2026, 6, 1), expected: false },
  ])('$label -> $expected', ({ date, expected }) => {
    expect(isHolidaySeason({ date })).toBe(expected);
  });
});
