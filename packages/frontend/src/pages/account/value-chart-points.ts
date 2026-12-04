import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import type { TransactionModel } from '@bt/shared/types';
import { compareAsc, isAfter, isBefore, subDays, subMonths } from 'date-fns';

import { type AssetPurchase, getLeadingPurchase } from './asset-purchase';

export interface ValueChartPoint {
  date: Date;
  value: number;
  /**
   * `purchase`: what was paid on the purchase date. `start`: zero the day before the first valuation,
   * so the line rises into it. `carried`: the account's current value at today. `edge`: the value in effect
   * at the start of a range that cuts off earlier points.
   */
  kind: 'valuation' | 'purchase' | 'start' | 'carried' | 'edge';
}

/**
 * Step points of a value-tracked account, oldest first. A value holds until the
 * next valuation. The line starts at the purchase when it is dated before the
 * first valuation, and otherwise at zero the day before the first valuation, so
 * a single value still draws a filled step. It ends at `today` on `currentValue`.
 */
export const buildValueChartPoints = ({
  valuations,
  currentValue,
  today,
  purchase,
}: {
  valuations: Pick<TransactionModel, 'time' | 'valueDate' | 'valueSetTo'>[];
  currentValue: number;
  today: Date;
  purchase?: AssetPurchase | null;
}): ValueChartPoint[] => {
  const points: ValueChartPoint[] = valuations
    .map((tx) => ({
      date: getTransactionRowDate({ transaction: tx }),
      value: tx.valueSetTo!,
      kind: 'valuation' as const,
    }))
    .sort((a, b) => compareAsc(a.date, b.date));

  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return points;

  const leadingPurchase = getLeadingPurchase({ purchase, firstValuationDate: first.date });
  if (leadingPurchase) {
    points.unshift({ date: leadingPurchase.date, value: leadingPurchase.price, kind: 'purchase' });
  } else {
    points.unshift({ date: subDays(first.date, 1), value: 0, kind: 'start' });
  }
  if (isBefore(last.date, today)) points.push({ date: today, value: currentValue, kind: 'carried' });

  return points;
};

const CUTTING_RANGES = [
  { range: '3m', months: 3 },
  { range: '1y', months: 12 },
  { range: '5y', months: 60 },
] as const;

export type ValueChartRange = (typeof CUTTING_RANGES)[number]['range'] | 'all';

export const getRangeStart = ({ range, today }: { range: ValueChartRange; today: Date }) => {
  const months = CUTTING_RANGES.find((cutting) => cutting.range === range)?.months;
  return months ? subMonths(today, months) : null;
};

/** Ranges that cut something off the full history, shortest first, then `all`. */
export const getAvailableRanges = ({ points, today }: { points: ValueChartPoint[]; today: Date }) => {
  const first = points[0];
  const cutting = first
    ? CUTTING_RANGES.filter(({ months }) => isAfter(subMonths(today, months), first.date)).map(({ range }) => range)
    : [];
  return [...cutting, 'all'] satisfies ValueChartRange[];
};

/** The shortest available range that still shows every valuation. */
export const getDefaultRange = ({ points, today }: { points: ValueChartPoint[]; today: Date }) => {
  const firstValuation = points.find((point) => point.kind === 'valuation');
  return (
    getAvailableRanges({ points, today }).find((range) => {
      const start = getRangeStart({ range, today });
      return !start || !firstValuation || !isAfter(start, firstValuation.date);
    }) ?? 'all'
  );
};

/** Drops points before `from` and starts the line at `from` with the value then in effect. */
export const clipPointsToRange = ({ points, from }: { points: ValueChartPoint[]; from: Date | null }) => {
  if (!from) return points;
  const firstInside = points.findIndex((point) => !isBefore(point.date, from));
  if (firstInside <= 0) return points;
  return [{ date: from, value: points[firstInside - 1]!.value, kind: 'edge' as const }, ...points.slice(firstInside)];
};

/**
 * Points closer than `minGapPx` to the first point of their group draw on top of each other,
 * so the group keeps only its latest point.
 */
export const collapseNearbyPoints = ({
  points,
  x,
  minGapPx,
}: {
  points: ValueChartPoint[];
  x: (point: ValueChartPoint) => number;
  minGapPx: number;
}) => {
  const kept: ValueChartPoint[] = [];
  let groupX = -Infinity;
  for (const point of points) {
    const px = x(point);
    if (kept.length > 0 && px - groupX < minGapPx) {
      kept[kept.length - 1] = point;
    } else {
      kept.push(point);
      groupX = px;
    }
  }
  return kept;
};
