import { toZonedWallClock } from '@common/utils/date';

/**
 * The calendar day (YYYY-MM-DD) of an ISO instant in `timezone`. Duplicate matching is
 * day-granular, so the fetch-window bounds, the existing-transaction index and the incoming
 * row key all use this helper with the same zone.
 */
export function importDayKey({ iso, timezone = 'UTC' }: { iso: string; timezone?: string }): string {
  return toZonedWallClock({ date: new Date(iso), timezone })
    .toISOString()
    .slice(0, 10);
}
