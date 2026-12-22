import { format } from 'date-fns';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { localDayStart, toDayKey } from './date';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('toDayKey', () => {
  it.each([
    { timezone: 'America/New_York', expected: '2026-11-30' },
    { timezone: 'Asia/Tokyo', expected: '2026-12-01' },
  ])('gives the local calendar day in $timezone', ({ timezone, expected }) => {
    vi.stubEnv('TZ', timezone);
    expect(toDayKey({ date: '2026-12-01T02:00:00.000Z' })).toBe(expected);
  });
});

describe('localDayStart', () => {
  it.each([
    { timezone: 'America/New_York', offsetMinutes: 300 },
    { timezone: 'UTC', offsetMinutes: 0 },
    { timezone: 'Asia/Tokyo', offsetMinutes: -540 },
  ])('keeps the calendar day at local midnight in $timezone', ({ timezone, offsetMinutes }) => {
    vi.stubEnv('TZ', timezone);

    const result = localDayStart({ day: '2026-12-01' });

    expect(result.getTimezoneOffset()).toBe(offsetMinutes);
    expect(format(result, 'yyyy-MM-dd HH:mm:ss')).toBe('2026-12-01 00:00:00');
  });
});
