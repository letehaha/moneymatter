import type { TransactionModel } from '@bt/shared/types';

export interface ValuationChange {
  amount: number;
  /** `null` when the previous value is not positive. */
  fraction: number | null;
}

/**
 * Change of each valuation against the one before it, by transaction id. `valuations` come oldest first;
 * the first compares with `baseline`, and has no change without one.
 */
export const valuationChanges = ({
  valuations,
  baseline,
}: {
  valuations: Pick<TransactionModel, 'id' | 'valueSetTo'>[];
  baseline?: number | null;
}) => {
  const changes = new Map<TransactionModel['id'], ValuationChange>();

  valuations.forEach((valuation, index) => {
    const previous = index === 0 ? baseline : valuations[index - 1]!.valueSetTo;
    if (previous == null || valuation.valueSetTo == null) return;

    const amount = valuation.valueSetTo - previous;
    changes.set(valuation.id, { amount, fraction: previous > 0 ? amount / previous : null });
  });

  return changes;
};
