/**
 * Extracts the UTC calendar day of a date as a `YYYY-MM-DD` string.
 *
 * Safe for both `Date` objects and date-ish strings (legacy `YYYY-MM-DD`
 * DATEONLY values and Postgres timestamptz text like `2026-06-20 12:00:00+00`).
 * Used so day-bucketing and day-level comparisons stay anchored to the UTC
 * calendar day regardless of the server's timezone — otherwise the same instant
 * could bucket into different days across deploys with different host TZs.
 *
 * String inputs are sliced (the first 10 chars are the `YYYY-MM-DD` prefix of
 * both shapes); `Date` inputs are read via the `getUTC*` accessors and
 * zero-padded.
 */
export const toUtcDateString = (date: Date | string): string => {
  if (typeof date === 'string') return date.length >= 10 ? date.slice(0, 10) : date;
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  return `${year}-${month < 10 ? '0' : ''}${month}-${day < 10 ? '0' : ''}${day}`;
};

/** The calendar day `date` falls on in the IANA `timezone`, as `YYYY-MM-DD`. */
export const toZonedDateString = ({ date, timezone }: { date: Date; timezone: string }): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(date);

/** The calendar day of `date` in the zone furthest ahead (UTC+14): no user's local day is later. */
export const latestDateString = ({ date }: { date: Date }): string =>
  toZonedDateString({ date, timezone: 'Etc/GMT-14' });

export const endOfUtcDay = ({ date }: { date: Date | string }): Date => {
  const end = new Date(date);
  end.setUTCHours(23, 59, 59, 999);
  return end;
};

const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

const wallClockFormatter = ({ timezone }: { timezone: string }): Intl.DateTimeFormat => {
  let formatter = wallClockFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    wallClockFormatters.set(timezone, formatter);
  }
  return formatter;
};

/** An instant whose UTC fields read as `date`'s wall-clock time in the IANA `timezone`. */
export const toZonedWallClock = ({ date, timezone }: { date: Date; timezone: string }): Date => {
  if (timezone === 'UTC') return date;

  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const { type, value } of wallClockFormatter({ timezone }).formatToParts(date)) parts[type] = Number(value);

  return new Date(
    Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!) +
      date.getUTCMilliseconds(),
  );
};

/** The instant the `YYYY-MM-DD` `day` starts in the IANA `timezone`. */
export const zonedDayStart = ({ day, timezone }: { day: string; timezone: string }): Date => {
  if (timezone === 'UTC') return new Date(day);

  const wall = Date.parse(day);
  const offsetAt = ({ instant }: { instant: number }) =>
    toZonedWallClock({ date: new Date(instant), timezone }).getTime() - instant;
  const dayMs = 24 * 60 * 60 * 1000;
  const candidates = [wall - dayMs, wall + dayMs].map((probe) => wall - offsetAt({ instant: probe }));
  const exact = candidates.filter((candidate) => offsetAt({ instant: candidate }) === wall - candidate);
  // A repeated midnight starts the day at its first occurrence. A midnight skipped by a DST jump
  // has no exact candidate: the day starts at the jump itself, the later candidate.
  return new Date(exact.length ? Math.min(...exact) : Math.max(...candidates));
};

/** The last millisecond of the `YYYY-MM-DD` `day` in the IANA `timezone`. */
export const zonedDayEnd = ({ day, timezone }: { day: string; timezone: string }): Date => {
  if (timezone === 'UTC') return endOfUtcDay({ date: day });

  const nextDay = toUtcDateString(new Date(Date.parse(day) + 24 * 60 * 60 * 1000));
  return new Date(zonedDayStart({ day: nextDay, timezone }).getTime() - 1);
};

export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The instant for a value that carries a `YYYY-MM-DD` date but no time. It falls on that date both
 * in `timezone` and in UTC, so the user's local day and every UTC-day rule (daily balances, bank
 * link cutoffs) agree. Midway through the overlap of the two days: 12:00 UTC shifted by half the offset.
 */
export const dateOnlyToInstant = ({ day, timezone }: { day: string; timezone: string }): Date => {
  const utcNoon = Date.parse(`${day}T12:00:00Z`);
  const offset = toZonedWallClock({ date: new Date(utcNoon), timezone }).getTime() - utcNoon;
  return new Date(utcNoon - offset / 2);
};

/** A provider date: date-only values through `dateOnlyToInstant`, anything else parsed as is. */
export const parseProviderDate = ({ value, timezone }: { value: string; timezone: string }): Date =>
  DATE_ONLY.test(value) ? dateOnlyToInstant({ day: value, timezone }) : new Date(value);
