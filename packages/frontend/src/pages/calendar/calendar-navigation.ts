import { toDayKey } from '@/common/utils/date';
import { addMonths, addWeeks, endOfMonth, parseISO } from 'date-fns';

const MONTHS_AHEAD_LIMIT = 12;

/** `yyyy-MM-dd` end of the month `MONTHS_AHEAD_LIMIT` months from today. */
export const lastNavigableDayKey = ({ todayKey }: { todayKey: string }): string =>
  toDayKey({ date: endOfMonth(addMonths(parseISO(todayKey), MONTHS_AHEAD_LIMIT)) });

/** True when the next period starts after the last navigable day. */
export const isPastForwardLimit = ({
  todayKey,
  visibleMonth,
  selectedDayKey,
  isWeekGrid,
}: {
  todayKey: string;
  visibleMonth: Date;
  selectedDayKey: string;
  isWeekGrid: boolean;
}): boolean => {
  const nextPeriodStart = isWeekGrid ? addWeeks(parseISO(selectedDayKey), 1) : addMonths(visibleMonth, 1);
  return toDayKey({ date: nextPeriodStart }) > lastNavigableDayKey({ todayKey });
};
