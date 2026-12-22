/** `month` is 1-based. */
export interface CalendarPage {
  year: number;
  month: number;
}

interface PageLimits {
  minPage?: CalendarPage | null;
  maxPage?: CalendarPage | null;
}

const DEFAULT_MIN_YEAR = 1900;
const DEFAULT_FUTURE_YEARS = 50;
const MONTHS_IN_YEAR = 12;

const toMonthIndex = ({ year, month }: CalendarPage) => year * MONTHS_IN_YEAR + month;

/** Years to offer, newest first. */
export function getSelectableYears({ minPage, maxPage, currentYear }: PageLimits & { currentYear: number }): number[] {
  const from = minPage?.year ?? DEFAULT_MIN_YEAR;
  const to = maxPage?.year ?? currentYear + DEFAULT_FUTURE_YEARS;

  return Array.from({ length: to - from + 1 }, (_, i) => to - i);
}

export function getSelectableMonths({ year, minPage, maxPage }: PageLimits & { year: number }): number[] {
  return Array.from({ length: MONTHS_IN_YEAR }, (_, i) => i + 1).filter((month) => {
    const index = toMonthIndex({ year, month });
    return (!minPage || index >= toMonthIndex(minPage)) && (!maxPage || index <= toMonthIndex(maxPage));
  });
}

export function clampPage({ page, minPage, maxPage }: PageLimits & { page: CalendarPage }): CalendarPage {
  if (minPage && toMonthIndex(page) < toMonthIndex(minPage)) return minPage;
  if (maxPage && toMonthIndex(page) > toMonthIndex(maxPage)) return maxPage;
  return page;
}
