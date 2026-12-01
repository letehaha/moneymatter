import { format } from 'date-fns';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { localDayStart } from './date';

describe('localDayStart', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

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
