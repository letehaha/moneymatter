import { getTransactionRowDate, isValuation } from '@/common/utils/valuation-dates';
import type { TransactionModel } from '@bt/shared/types';
import { isBefore, startOfDay } from 'date-fns';

export interface ValueChartPoint {
  date: Date;
  value: number;
  /** The account's current value at today; not a valuation of its own. */
  carried?: true;
}

/**
 * Step points of a value-tracked account, oldest first. A value holds until the
 * next valuation. The line ends at `today` on `currentValue`, which also counts
 * transfers made after the latest valuation.
 */
export const buildValueChartPoints = ({
  valuations,
  currentValue,
  today,
}: {
  valuations: Pick<TransactionModel, 'time' | 'valueDate' | 'valueSetTo'>[];
  currentValue: number;
  today: Date;
}): ValueChartPoint[] => {
  const points: ValueChartPoint[] = valuations
    .filter((transaction) => isValuation({ transaction }))
    .map((tx) => ({ date: getTransactionRowDate({ transaction: tx }), value: tx.valueSetTo! }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const last = points.at(-1);
  const day = startOfDay(today);
  if (last && isBefore(last.date, day)) points.push({ date: day, value: currentValue, carried: true });

  return points;
};
