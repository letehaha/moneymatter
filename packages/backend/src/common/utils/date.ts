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
