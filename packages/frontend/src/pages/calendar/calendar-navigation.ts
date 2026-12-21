import { addMonths, addWeeks, endOfMonth, parseISO } from 'date-fns';

import { toDayKey } from './calendar-items';

export const MONTHS_AHEAD_LIMIT = 12;

/** True when the next period starts after the end of the month `MONTHS_AHEAD_LIMIT` months from today. */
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
  const lastNavigableDayKey = toDayKey({ date: endOfMonth(addMonths(parseISO(todayKey), MONTHS_AHEAD_LIMIT)) });
  const nextPeriodStart = isWeekGrid ? addWeeks(parseISO(selectedDayKey), 1) : addMonths(visibleMonth, 1);
  return toDayKey({ date: nextPeriodStart }) > lastNavigableDayKey;
};
