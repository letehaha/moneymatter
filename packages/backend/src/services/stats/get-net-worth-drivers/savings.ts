import { type MinorUnits, TRANSACTION_TYPES, asMinorUnits } from '@bt/shared/types';
import type { Money } from '@common/types/money';
import { type CategoryRefundPair, refundLegs } from '@services/stats/category-allocation';
import { type PeriodBucket, buildBucketLookup } from '@services/stats/utils';

export interface SavingsTransactionRow {
  time: string | Date;
  refAmount: Money;
  transactionType: TRANSACTION_TYPES;
}

interface SavingsMinor {
  income: MinorUnits;
  expenses: MinorUnits;
  net: MinorUnits;
}

/**
 * Per-bucket income/expense totals in base-currency minor units, like `get-cash-flow`:
 * expenses accumulate as a positive number and `net` is `income - expenses`. Unlike it,
 * a loan payment always counts only its interest part.
 *
 * Transfers are filtered out at the query level, except the interest part of a same-currency
 * loan payment's cash leg, which is what makes savings "money that actually entered or left
 * the user's finances" rather than money shuffled between their own accounts.
 *
 * Refunded money was neither spent nor earned, so each in-scope side of a pair is
 * subtracted in its own transaction's bucket — the same netting `get-cash-flow` does.
 */
export const accumulateSavings = ({
  transactions,
  buckets,
  refundPairs = [],
  decimals,
  timezone,
}: {
  transactions: SavingsTransactionRow[];
  buckets: PeriodBucket[];
  refundPairs?: CategoryRefundPair[];
  /** Decimals of the base currency: the scale `refAmount` is converted to minor units at. */
  decimals: number;
  timezone?: string;
}): SavingsMinor[] => {
  const savings: SavingsMinor[] = buckets.map(() => ({
    income: asMinorUnits(0),
    expenses: asMinorUnits(0),
    net: asMinorUnits(0),
  }));
  const lookupBucket = buildBucketLookup({ buckets, timezone });

  for (const tx of transactions) {
    const bucketIndex = lookupBucket({ transactionTime: new Date(tx.time) });
    if (bucketIndex === -1) continue;

    const bucket = savings[bucketIndex]!;
    const amount = tx.refAmount.toMinorUnits({ decimals });

    if (tx.transactionType === TRANSACTION_TYPES.income) {
      bucket.income = asMinorUnits(bucket.income + amount);
    } else if (tx.transactionType === TRANSACTION_TYPES.expense) {
      bucket.expenses = asMinorUnits(bucket.expenses + amount);
    }
  }

  for (const side of [TRANSACTION_TYPES.expense, TRANSACTION_TYPES.income]) {
    for (const leg of refundLegs({ pairs: refundPairs, side })) {
      const bucketIndex = lookupBucket({ transactionTime: leg.time });
      if (bucketIndex === -1) continue;

      const bucket = savings[bucketIndex]!;
      if (side === TRANSACTION_TYPES.income) {
        bucket.income = asMinorUnits(bucket.income + leg.minor);
      } else {
        bucket.expenses = asMinorUnits(bucket.expenses + leg.minor);
      }
    }
  }

  for (const bucket of savings) {
    bucket.net = asMinorUnits(bucket.income - bucket.expenses);
  }

  return savings;
};
