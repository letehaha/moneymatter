import { type Day, addMonths, endOfMonth, parseISO, startOfMonth } from 'date-fns';

import { buildMonthGridDays, toDayKey } from './calendar-items';

/** The grid range of each month from the anchor's month on, so the feed reuses the grid's queries. */
export const buildFeedRanges = ({
  anchorKey,
  monthCount,
  weekStartsOn,
}: {
  anchorKey: string;
  monthCount: number;
  weekStartsOn: Day;
}) =>
  Array.from({ length: monthCount }, (_, index) => {
    const month = addMonths(startOfMonth(parseISO(anchorKey)), index);
    const days = buildMonthGridDays({ month, weekStartsOn });
    return {
      fromKey: toDayKey({ date: days[0]! }),
      toKey: toDayKey({ date: days.at(-1)! }),
      monthEndKey: toDayKey({ date: endOfMonth(month) }),
    };
  });

/** The anchor day, then every later loaded day that has something on it, in order. */
export const buildFeedDayKeys = ({
  anchorKey,
  loadedToKey,
  busyDayKeys,
}: {
  anchorKey: string;
  /** Null until the first month loads. */
  loadedToKey: string | null;
  busyDayKeys: string[];
}): string[] => {
  if (!loadedToKey) return [];
  const later = new Set(busyDayKeys.filter((key) => key > anchorKey && key <= loadedToKey));
  return [anchorKey, ...[...later].sort()];
};
