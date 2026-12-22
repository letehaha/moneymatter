import { toDayKey } from '@/common/utils/date';
import { type Day, addMonths, endOfMonth, parseISO, startOfMonth } from 'date-fns';

import { buildMonthGridDays } from './calendar-items';

/** The grid range of each month from `monthsBefore` months before the anchor's month on, so the feed reuses the grid's queries. */
export const buildFeedRanges = ({
  anchorKey,
  monthsBefore = 0,
  monthCount,
  weekStartsOn,
}: {
  anchorKey: string;
  monthsBefore?: number;
  /** The anchor's month and the months after it. */
  monthCount: number;
  weekStartsOn: Day;
}) =>
  Array.from({ length: monthsBefore + monthCount }, (_, index) => {
    const month = addMonths(startOfMonth(parseISO(anchorKey)), index - monthsBefore);
    const days = buildMonthGridDays({ month, weekStartsOn });
    return {
      fromKey: toDayKey({ date: days[0]! }),
      toKey: toDayKey({ date: days.at(-1)! }),
      monthEndKey: toDayKey({ date: endOfMonth(month) }),
    };
  });

/** Every loaded day that has something on it, in order, with the anchor day always in. */
export const buildFeedDayKeys = ({
  anchorKey,
  loadedFromKey,
  loadedToKey,
  busyDayKeys,
}: {
  anchorKey: string;
  loadedFromKey: string;
  /** Null until the first month loads. */
  loadedToKey: string | null;
  busyDayKeys: string[];
}): string[] => {
  if (!loadedToKey) return [];
  const days = new Set(busyDayKeys.filter((key) => key >= loadedFromKey && key <= loadedToKey));
  days.add(anchorKey);
  return [...days].sort();
};

/** The unbroken run of loaded months around the anchor's month at `anchorIndex`, as `[start, end)`; empty until that month loads. */
export const getLoadedWindow = ({ loaded, anchorIndex }: { loaded: boolean[]; anchorIndex: number }) => {
  let end = anchorIndex;
  while (end < loaded.length && loaded[end]) end++;
  let start = anchorIndex;
  if (end > anchorIndex) while (start > 0 && loaded[start - 1]) start--;
  return { start, end };
};
