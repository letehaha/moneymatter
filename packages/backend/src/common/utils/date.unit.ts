import { describe, expect, it } from '@jest/globals';

import {
  dateOnlyToInstant,
  parseProviderDate,
  toUtcDateString,
  toZonedWallClock,
  zonedDayEnd,
  zonedDayStart,
} from './date';

describe('toUtcDateString', () => {
  describe('Date input', () => {
    it('formats a standard mid-year UTC date', () => {
      expect(toUtcDateString(new Date('2025-06-15T12:34:56Z'))).toBe('2025-06-15');
    });

    it('zero-pads single-digit months', () => {
      expect(toUtcDateString(new Date('2025-01-15T00:00:00Z'))).toBe('2025-01-15');
      expect(toUtcDateString(new Date('2025-09-15T00:00:00Z'))).toBe('2025-09-15');
    });

    it('zero-pads single-digit days', () => {
      expect(toUtcDateString(new Date('2025-06-01T00:00:00Z'))).toBe('2025-06-01');
      expect(toUtcDateString(new Date('2025-06-09T00:00:00Z'))).toBe('2025-06-09');
    });

    it('zero-pads single-digit month AND day together', () => {
      expect(toUtcDateString(new Date('2025-01-01T00:00:00Z'))).toBe('2025-01-01');
      expect(toUtcDateString(new Date('2025-09-09T00:00:00Z'))).toBe('2025-09-09');
    });

    it('uses UTC, not local timezone', () => {
      // 2025-01-15 at 23:30 UTC is 2025-01-16 in tz=+02:00 (and 2025-01-15 in
      // tz=-05:00). The helper must return the UTC calendar day regardless of
      // the host TZ — otherwise rate/price keys disagree across deploys.
      expect(toUtcDateString(new Date('2025-01-15T23:30:00Z'))).toBe('2025-01-15');
      expect(toUtcDateString(new Date('2025-01-16T00:30:00Z'))).toBe('2025-01-16');
    });

    it('handles the last day of the year', () => {
      expect(toUtcDateString(new Date('2025-12-31T23:59:59Z'))).toBe('2025-12-31');
    });

    it('handles the first day of the year', () => {
      expect(toUtcDateString(new Date('2025-01-01T00:00:00Z'))).toBe('2025-01-01');
    });

    it('handles a leap-day', () => {
      expect(toUtcDateString(new Date('2024-02-29T00:00:00Z'))).toBe('2024-02-29');
    });

    it('handles a four-digit year far in the past', () => {
      expect(toUtcDateString(new Date('1999-12-31T00:00:00Z'))).toBe('1999-12-31');
    });

    it('handles a four-digit year far in the future', () => {
      expect(toUtcDateString(new Date('2999-07-04T00:00:00Z'))).toBe('2999-07-04');
    });
  });

  describe('string input', () => {
    it('slices an ISO timestamp to YYYY-MM-DD', () => {
      expect(toUtcDateString('2025-01-15T00:00:00.000Z')).toBe('2025-01-15');
      expect(toUtcDateString('2025-12-31T23:59:59Z')).toBe('2025-12-31');
    });

    it('slices a Postgres timestamptz text representation', () => {
      expect(toUtcDateString('2026-06-20 12:00:00+00')).toBe('2026-06-20');
    });

    it('returns an already-formatted YYYY-MM-DD string unchanged', () => {
      expect(toUtcDateString('2025-06-15')).toBe('2025-06-15');
    });

    it('slices any string at least 10 chars long', () => {
      // The helper does not validate format — it trusts the caller passes
      // either an ISO-shaped timestamp or a YYYY-MM-DD value (both start with
      // 10 chars of date). Anything longer is sliced to the first 10 chars.
      expect(toUtcDateString('2025-06-15extra')).toBe('2025-06-15');
    });

    it('returns a short string unchanged (defensive edge case)', () => {
      expect(toUtcDateString('')).toBe('');
      expect(toUtcDateString('2025-06')).toBe('2025-06');
    });
  });
});

describe('zoned day helpers', () => {
  const start = ({ day, timezone }: { day: string; timezone: string }) =>
    zonedDayStart({ day, timezone }).toISOString();

  it('starts a day at local midnight across DST changes', () => {
    expect(start({ day: '2025-03-09', timezone: 'America/Chicago' })).toBe('2025-03-09T06:00:00.000Z');
    expect(start({ day: '2025-03-10', timezone: 'America/Chicago' })).toBe('2025-03-10T05:00:00.000Z');
    expect(start({ day: '2025-11-03', timezone: 'America/Chicago' })).toBe('2025-11-03T06:00:00.000Z');
    expect(start({ day: '2025-04-06', timezone: 'Pacific/Auckland' })).toBe('2025-04-05T11:00:00.000Z');
    expect(start({ day: '2025-09-07', timezone: 'America/Santiago' })).toBe('2025-09-07T04:00:00.000Z');
  });

  it('starts a day at the first of two repeated midnights', () => {
    expect(start({ day: '2021-10-29', timezone: 'Asia/Amman' })).toBe('2021-10-28T21:00:00.000Z');
  });

  it('ends a day one millisecond before the next local midnight', () => {
    expect(zonedDayEnd({ day: '2025-01-31', timezone: 'America/Chicago' }).toISOString()).toBe(
      '2025-02-01T05:59:59.999Z',
    );
    expect(zonedDayEnd({ day: '2025-03-09', timezone: 'America/Chicago' }).toISOString()).toBe(
      '2025-03-10T04:59:59.999Z',
    );
  });

  it('keeps UTC bounds identical to the UTC helpers', () => {
    expect(start({ day: '2025-01-31', timezone: 'UTC' })).toBe('2025-01-31T00:00:00.000Z');
    expect(zonedDayEnd({ day: '2025-01-31', timezone: 'UTC' }).toISOString()).toBe('2025-01-31T23:59:59.999Z');
  });

  it('reads an instant as the wall clock of the zone', () => {
    expect(
      toZonedWallClock({ date: new Date('2025-02-01T02:22:00.123+03:00'), timezone: 'Europe/Istanbul' }).toISOString(),
    ).toBe('2025-02-01T02:22:00.123Z');
    expect(
      toZonedWallClock({ date: new Date('2025-01-31T21:00:00-06:00'), timezone: 'America/Chicago' }).toISOString(),
    ).toBe('2025-01-31T21:00:00.000Z');
  });
});

describe('date-only values', () => {
  const instant = ({ day, timezone }: { day: string; timezone: string }) => dateOnlyToInstant({ day, timezone });

  it('lands on the date both locally and in UTC', () => {
    for (const timezone of ['UTC', 'America/Los_Angeles', 'Pacific/Auckland', 'Pacific/Kiritimati', 'Etc/GMT+12']) {
      for (const day of ['2025-01-31', '2025-07-15']) {
        const result = instant({ day, timezone });
        expect(toUtcDateString(result)).toBe(day);
        expect(toZonedWallClock({ date: result, timezone }).toISOString().slice(0, 10)).toBe(day);
      }
    }
  });

  it('sits midway between the two days', () => {
    expect(instant({ day: '2025-01-31', timezone: 'UTC' }).toISOString()).toBe('2025-01-31T12:00:00.000Z');
    expect(instant({ day: '2025-01-31', timezone: 'America/Los_Angeles' }).toISOString()).toBe(
      '2025-01-31T16:00:00.000Z',
    );
    expect(instant({ day: '2025-01-31', timezone: 'Pacific/Auckland' }).toISOString()).toBe('2025-01-31T05:30:00.000Z');
  });

  it('parses only date-only provider values through the zone', () => {
    expect(parseProviderDate({ value: '2025-01-31', timezone: 'Pacific/Auckland' }).toISOString()).toBe(
      '2025-01-31T05:30:00.000Z',
    );
    expect(parseProviderDate({ value: '2025-01-31T09:15:00+13:00', timezone: 'Pacific/Auckland' }).toISOString()).toBe(
      '2025-01-30T20:15:00.000Z',
    );
  });
});
