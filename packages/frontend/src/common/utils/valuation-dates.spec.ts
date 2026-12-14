import { format } from 'date-fns';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fromValuationDatePayload, getTransactionRowDate, toValuationDatePayload } from './valuation-dates';

// Offsets in January, as `getTimezoneOffset()` reports them (minutes, sign inverted).
const TIMEZONES = [
  { tz: 'Europe/Kyiv', januaryOffset: -120 },
  { tz: 'Pacific/Auckland', januaryOffset: -780 },
  { tz: 'America/Los_Angeles', januaryOffset: 480 },
];

const day = (date: Date) => format(date, 'yyyy-MM-dd');

describe.each(TIMEZONES)('valuation dates in $tz', ({ tz, januaryOffset }) => {
  const previousTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = tz;
  });

  afterAll(() => {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  });

  it('runs in the requested timezone', () => {
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(januaryOffset);
  });

  describe('toValuationDatePayload', () => {
    it.each([
      { label: 'local midnight', date: () => new Date(2026, 0, 15, 0, 0) },
      { label: 'late evening', date: () => new Date(2026, 0, 15, 23, 59) },
    ])('sends the picked local day at $label', ({ date }) => {
      expect(toValuationDatePayload({ date: date() })).toBe('2026-01-15');
    });
  });

  describe('fromValuationDatePayload', () => {
    it('reads the day as local midnight and round-trips through toValuationDatePayload', () => {
      const date = fromValuationDatePayload({ value: '2026-01-15' });

      expect(date).toEqual(new Date(2026, 0, 15));
      expect(toValuationDatePayload({ date })).toBe('2026-01-15');
    });
  });

  describe('getTransactionRowDate', () => {
    it('dates a valuation by its valueDate, not its 12:00 UTC time', () => {
      const transaction = { valueDate: '2026-01-15', time: new Date('2026-01-15T12:00:00.000Z') };

      expect(day(getTransactionRowDate({ transaction }))).toBe('2026-01-15');
    });

    it('dates any other row by its time', () => {
      const time = new Date('2026-01-15T22:30:00.000Z');

      expect(getTransactionRowDate({ transaction: { valueDate: null, time } }).getTime()).toBe(time.getTime());
    });
  });
});
