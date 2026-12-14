import type { LoanEventApi, LoanPaymentSplitApi } from '@bt/shared/types';
import {
  addMonths,
  differenceInCalendarMonths,
  endOfMonth,
  format,
  startOfMonth,
  startOfQuarter,
  startOfYear,
  subMonths,
} from 'date-fns';

export type SplitPart = 'principal' | 'interest' | 'fees';
export type SplitGranularity = 'month' | 'quarter' | 'year';

const MAX_MONTHLY_SPAN = 36;
const MAX_QUARTERLY_SPAN = 72;
const MONTHS_PER_BUCKET: Record<SplitGranularity, number> = { month: 1, quarter: 3, year: 12 };
const OUTLIER_FACTOR = 2;

export interface SplitBucket {
  start: Date;
  paymentsCount: number;
  /** Outside the monthly view, the average per month that had payments. */
  principal: number;
  interest: number;
  fees: number;
  notSplit: number;
  total: number;
  known: Record<SplitPart, boolean>;
  /** How far the total goes above the chart's ceiling; 0 unless the bucket is clipped. */
  overflow: number;
  rateChange: { from: number; to: number } | null;
}

export interface SplitHistory {
  granularity: SplitGranularity;
  buckets: SplitBucket[];
  /** The tallest bar the chart draws. */
  ceiling: number;
  payments: LoanPaymentSplitApi[];
  /** Payments missing (part of) their split; `other_currency` can't be split and isn't counted. */
  unsplit: LoanPaymentSplitApi[];
  parts: SplitPart[];
  /** Some payment is split and none of them has interest. */
  noInterest: boolean;
}

export type SplitNote = { kind: 'rateChange'; start: Date; from: number; to: number };

export const DEFAULT_HISTORY_MONTHS = 12;

export const lastMonthsPeriod = ({ count, today = new Date() }: { count: number; today?: Date }) => ({
  from: startOfMonth(subMonths(today, count - 1)),
  to: endOfMonth(today),
});

export const pickGranularity = ({ months }: { months: number }): SplitGranularity => {
  if (months <= MAX_MONTHLY_SPAN) return 'month';
  if (months <= MAX_QUARTERLY_SPAN) return 'quarter';
  return 'year';
};

const bucketStartOf = ({ date, granularity }: { date: Date; granularity: SplitGranularity }) => {
  if (granularity === 'quarter') return startOfQuarter(date);
  if (granularity === 'year') return startOfYear(date);
  return startOfMonth(date);
};

const isUnsplit = ({ payment }: { payment: LoanPaymentSplitApi }) =>
  payment.status === 'missing_interest' || payment.status === 'not_split';

const partsOf = ({ payment }: { payment: LoanPaymentSplitApi }) => {
  switch (payment.status) {
    case 'split':
      return { principal: payment.principal, interest: payment.interest ?? 0, fees: payment.fees ?? 0, notSplit: 0 };
    case 'missing_interest':
      return { principal: payment.principal, interest: 0, fees: 0, notSplit: payment.total - payment.principal };
    case 'not_split':
      return { principal: 0, interest: 0, fees: 0, notSplit: payment.total };
    case 'other_currency':
      return { principal: payment.principal, interest: 0, fees: 0, notSplit: 0 };
  }
};

const median = ({ values }: { values: number[] }) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/**
 * Groups the payments inside `from`–`to` by the local month of their time. The buckets run from the
 * first to the last payment in the period, so months before or after them aren't shown as missed.
 */
export const buildSplitHistory = ({
  payments,
  events,
  from,
  to,
}: {
  payments: LoanPaymentSplitApi[];
  events: LoanEventApi[];
  from: Date;
  to: Date;
}): SplitHistory | null => {
  const inPeriod = payments
    .map((payment) => ({ payment, date: new Date(payment.time) }))
    .filter(({ date }) => date >= from && date <= to)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  if (inPeriod.length === 0) return null;

  const firstMonth = startOfMonth(inPeriod[0]!.date);
  const lastMonth = startOfMonth(inPeriod.at(-1)!.date);
  const granularity = pickGranularity({ months: differenceInCalendarMonths(lastMonth, firstMonth) + 1 });
  const step = MONTHS_PER_BUCKET[granularity];

  const starts: Date[] = [];
  for (
    let start = bucketStartOf({ date: firstMonth, granularity });
    start <= lastMonth;
    start = addMonths(start, step)
  ) {
    starts.push(start);
  }
  const indexOf = ({ date }: { date: Date }) => Math.floor(differenceInCalendarMonths(date, starts[0]!) / step);

  const groups = starts.map(() => ({
    payments: [] as LoanPaymentSplitApi[],
    months: new Set<string>(),
  }));
  for (const { payment, date } of inPeriod) {
    const group = groups[indexOf({ date })]!;
    group.payments.push(payment);
    group.months.add(format(date, 'yyyy-MM'));
  }

  const buckets: SplitBucket[] = groups.map((group, index) => {
    const divisor = Math.max(1, group.months.size);
    const sums = { principal: 0, interest: 0, fees: 0, notSplit: 0 };
    for (const payment of group.payments) {
      const parts = partsOf({ payment });
      sums.principal += parts.principal;
      sums.interest += parts.interest;
      sums.fees += parts.fees;
      sums.notSplit += parts.notSplit;
    }
    const hasPayments = group.payments.length > 0;
    const allSplit = hasPayments && group.payments.every((payment) => payment.status === 'split');
    const principal = sums.principal / divisor;
    const interest = sums.interest / divisor;
    const fees = sums.fees / divisor;
    const notSplit = sums.notSplit / divisor;
    return {
      start: starts[index]!,
      paymentsCount: group.payments.length,
      principal,
      interest,
      fees,
      notSplit,
      total: principal + interest + fees + notSplit,
      known: {
        principal: hasPayments && group.payments.every((payment) => payment.status !== 'not_split'),
        interest: allSplit,
        fees: allSplit,
      },
      overflow: 0,
      rateChange: null,
    };
  });

  // ponytail: outlier heuristic, a bucket above 2x the median total is treated as an overpayment and
  // clipped to the tallest other bar; a loan whose regular payment doubles mid-way gets clipped too.
  const totals = buckets.filter((bucket) => bucket.paymentsCount > 0).map((bucket) => bucket.total);
  const outlierAbove = OUTLIER_FACTOR * median({ values: totals });
  const regular = totals.filter((total) => total <= outlierAbove);
  const ceiling = Math.max(...regular);
  for (const bucket of buckets) {
    if (bucket.total > outlierAbove) bucket.overflow = bucket.total - ceiling;
  }

  const rangeEnd = addMonths(starts.at(-1)!, step);
  for (const event of events) {
    if (event.type !== 'rate_change') continue;
    const at = new Date(event.at);
    if (at < starts[0]! || at >= rangeEnd || at < from || at > to) continue;
    const bucket = buckets[indexOf({ date: at })]!;
    bucket.rateChange = { from: bucket.rateChange?.from ?? event.from, to: event.to };
  }

  const splitPayments = inPeriod.filter(({ payment }) => payment.status === 'split');
  const hasInterest = splitPayments.some(({ payment }) => (payment.interest ?? 0) > 0);
  const hasFees = splitPayments.some(({ payment }) => (payment.fees ?? 0) > 0);

  return {
    granularity,
    buckets,
    ceiling,
    payments: inPeriod.map(({ payment }) => payment),
    unsplit: inPeriod.filter(({ payment }) => isUnsplit({ payment })).map(({ payment }) => payment),
    parts: [
      ...(buckets.some((bucket) => bucket.principal > 0) ? (['principal'] as const) : []),
      ...(hasInterest ? (['interest'] as const) : []),
      ...(hasFees ? (['fees'] as const) : []),
    ],
    noInterest: splitPayments.length > 0 && !hasInterest,
  };
};

/** A clipped bucket's parts, scaled down so they add up to the ceiling. */
export const shownParts = ({ bucket, ceiling }: { bucket: SplitBucket; ceiling: number }) => {
  const scale = bucket.overflow > 0 && bucket.total > 0 ? ceiling / bucket.total : 1;
  return {
    principal: bucket.principal * scale,
    interest: bucket.interest * scale,
    fees: bucket.fees * scale,
    notSplit: bucket.notSplit * scale,
  };
};

export const buildSplitNotes = ({ history }: { history: SplitHistory }): SplitNote[] =>
  history.buckets.flatMap((bucket) =>
    bucket.rateChange ? [{ kind: 'rateChange' as const, start: bucket.start, ...bucket.rateChange }] : [],
  );
