import { format, parseISO } from 'date-fns';

/**
 * UTC calendar day of `date` as `yyyy-MM-dd` — exactly what SQL `DATE("time")`
 * yields in the backend's UTC database (mirror of the backend's `utcDayKey`).
 * Use it whenever a day classification must match the server's, never the
 * browser-local day.
 */
export function utcDayKey({ date }: { date: Date | string }): string {
  return new Date(date).toISOString().slice(0, 10);
}

/**
 * Local midnight of a `yyyy-MM-dd` calendar day.
 * Never `new Date(day)` here: it parses as UTC midnight, which is the previous
 * local day in every timezone west of UTC.
 */
export function localDayStart({ day }: { day: string }): Date {
  return parseISO(day);
}

/** Browser-local calendar day of `date` as `yyyy-MM-dd`. */
export const toDayKey = ({ date }: { date: Date | string }): string => format(new Date(date), 'yyyy-MM-dd');

/**
 * Format an ISO date string for compact UI display (e.g. "29 May 2026").
 * Falls back to the raw input if the value can't be parsed, so callers can
 * pass user-entered or partially-populated values without crashing.
 */
export function formatShortDate(iso: string): string {
  try {
    const parsed = parseISO(iso);
    if (Number.isNaN(parsed.getTime())) return iso;
    return format(parsed, 'dd MMM yyyy');
  } catch {
    return iso;
  }
}
