import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import type { TransactionModel } from '@bt/shared/types';
import { compareAsc, isBefore, subDays } from 'date-fns';

import { type AssetPurchase, getLeadingPurchase } from './asset-purchase';

export interface ValueChartPoint {
  date: Date;
  value: number;
  /**
   * `purchase`: what was paid on the purchase date. `start`: zero the day before the first valuation,
   * so the line rises into it. `carried`: the account's current value at today.
   */
  kind: 'valuation' | 'purchase' | 'start' | 'carried';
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
