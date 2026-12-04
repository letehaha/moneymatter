import { timeDay, timeMonth, timeYear } from 'd3';

/** Below this width charts switch to fewer ticks and narrower margins. */
export const COMPACT_CHART_WIDTH_PX = 480;

/** A span shorter than a year never holds the same month start twice, so its labels can skip the year. */
const MONTH_YEAR_SPAN_DAYS = 364;
const MONTH_SPAN_DAYS = 60;
const DAYS_PER_MONTH = 30;
const MONTH_TICK_STEPS = [1, 2, 3, 6];

/** Time-axis tick label that gets coarser as the span grows; `format` is the locale-aware date-fns formatter. */
export const formatTimeAxisLabel = ({
  date,
  spanDays,
  format,
}: {
  date: Date;
  spanDays: number;
  format: (date: Date, pattern: string) => string;
}) => {
  if (spanDays > MONTH_YEAR_SPAN_DAYS) return format(date, 'MMM yyyy');
  if (spanDays > MONTH_SPAN_DAYS) return format(date, 'MMM');
  return format(date, 'MMM d');
};

/** d3 `ticks()` argument no finer than `formatTimeAxisLabel`, so no two ticks share a label. */
export const getTimeAxisTicks = ({ spanDays, maxTicks }: { spanDays: number; maxTicks: number }) => {
  if (spanDays <= maxTicks) return timeDay;
  if (spanDays <= MONTH_SPAN_DAYS) return maxTicks;
  const months = spanDays / DAYS_PER_MONTH;
  const monthStep = MONTH_TICK_STEPS.find((step) => months / step <= maxTicks);
  if (monthStep) return timeMonth.every(monthStep)!;
  if (spanDays <= MONTH_YEAR_SPAN_DAYS) return timeMonth.every(MONTH_TICK_STEPS.at(-1)!)!;
  return timeYear.every(Math.ceil(months / 12 / maxTicks))!;
};
