import { isValuation } from '@/common/utils/valuation-dates';
import { type TransactionModel, sumTransactionTotals } from '@bt/shared/types';
import { type Locale, differenceInCalendarDays, format, isSameYear } from 'date-fns';

export interface DayHeaderRow {
  type: 'day-header';
  dayKey: string;
  /** Unique per list even when a day repeats out of order. */
  key: string;
  date: Date;
}

const DAY_KEY_FORMAT = 'yyyy-MM-dd';
/** A weekday name is unambiguous only within the past week. */
const WEEKDAY_LABEL_MAX_DAYS_AGO = 6;

export const isDayHeader = (row: unknown): row is DayHeaderRow =>
  typeof row === 'object' && row !== null && (row as DayHeaderRow).type === 'day-header';

const toDayKey = ({ date }: { date: Date }) => format(date, DAY_KEY_FORMAT);

/** Puts a header before each row whose local calendar day differs from the previous dated row's. */
export function insertDayHeaders<T>({
  rows,
  getDate,
}: {
  rows: T[];
  getDate: (row: T) => Date | null;
}): (T | DayHeaderRow)[] {
  const result: (T | DayHeaderRow)[] = [];
  const seenCount = new Map<string, number>();
  let lastDayKey: string | null = null;

  for (const row of rows) {
    const date = getDate(row);
    if (date) {
      const dayKey = toDayKey({ date });
      if (dayKey !== lastDayKey) {
        const seen = seenCount.get(dayKey) ?? 0;
        seenCount.set(dayKey, seen + 1);
        result.push({ type: 'day-header', dayKey, key: seen ? `${dayKey}~${seen}` : dayKey, date });
        lastDayKey = dayKey;
      }
    }
    result.push(row);
  }

  return result;
}

/** Net (income − expense) per local day in base currency; internal transfers and valuations don't count. */
export function sumNetByDay({
  transactions,
  getDate,
}: {
  transactions: TransactionModel[];
  getDate: (tx: TransactionModel) => Date;
}): Map<string, number> {
  const byDay = new Map<string, TransactionModel[]>();
  for (const tx of transactions) {
    if (isValuation({ transaction: tx })) continue;
    const dayKey = toDayKey({ date: getDate(tx) });
    const dayTxs = byDay.get(dayKey);
    if (dayTxs) dayTxs.push(tx);
    else byDay.set(dayKey, [tx]);
  }

  const totals = new Map<string, number>();
  for (const [dayKey, dayTxs] of byDay) {
    const { net } = sumTransactionTotals(
      dayTxs.map((tx) => ({ ...tx, refAmount: tx.matchedRefAmount ?? tx.refAmount })),
    );
    totals.set(dayKey, net);
  }
  return totals;
}

/** Adds the header of the first index's day when it lies above the range, so it can stay pinned over its day. */
export function withDayHeaderOfFirstRow({ rows, indexes }: { rows: readonly unknown[]; indexes: number[] }) {
  const [first] = indexes;
  if (first === undefined || isDayHeader(rows[first])) return indexes;
  for (let index = first - 1; index >= 0; index--) {
    if (isDayHeader(rows[index])) return [index, ...indexes];
  }
  return indexes;
}

/** Spacers around rows rendered in normal flow; an injected header sits right above the next rendered row. */
export function getFlowPadding({
  items,
  scrollMargin,
  totalSize,
}: {
  items: { start: number; end: number; size: number }[];
  scrollMargin: number;
  totalSize: number;
}) {
  const [first, second] = items;
  const last = items.at(-1);
  if (!first || !last) return { top: 0, bottom: 0 };
  const top = second && first.end < second.start ? second.start - first.size : first.start;
  return { top: top - scrollMargin, bottom: totalSize - (last.end - scrollMargin) };
}

const capitalize = ({ text, intlLocale }: { text: string; intlLocale: string }) =>
  text.charAt(0).toLocaleUpperCase(intlLocale) + text.slice(1);

/** Today / Yesterday / Tomorrow, then weekday names for the past week, then the date. */
export function getDayHeaderLabel({
  date,
  now,
  locale,
  intlLocale,
}: {
  date: Date;
  now: Date;
  locale: Locale;
  intlLocale: string;
}): { primary: string; secondary: string | null } {
  const daysAgo = differenceInCalendarDays(now, date);
  const sameYear = isSameYear(date, now);
  const dayMonth = format(date, sameYear ? 'd MMM' : 'd MMM yyyy', { locale });

  if (Math.abs(daysAgo) <= 1) {
    const relative = new Intl.RelativeTimeFormat(intlLocale, { numeric: 'auto' }).format(-daysAgo, 'day');
    return { primary: capitalize({ text: relative, intlLocale }), secondary: dayMonth };
  }
  if (daysAgo > 1 && daysAgo <= WEEKDAY_LABEL_MAX_DAYS_AGO) {
    return { primary: capitalize({ text: format(date, 'cccc', { locale }), intlLocale }), secondary: dayMonth };
  }
  return { primary: format(date, sameYear ? 'EEE, d MMM' : 'EEE, d MMM yyyy', { locale }), secondary: null };
}
