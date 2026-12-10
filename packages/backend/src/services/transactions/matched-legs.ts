import { type LegFilters, hasLegFilters, legMatchesFilters } from '@bt/shared/transactions/leg-filters';
import type { RecordId } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { loadTransactionLegs } from '@services/stats/category-allocation';

interface MatchedShare {
  /** Integer minor units of the base currency at the `decimals` passed in. */
  refMinor: number;
  /** In the transaction's own currency. */
  amount: Money;
}

/**
 * The share of each split transaction that its matching legs carry. Empty without a leg filter.
 * Rows without splits are left out: their single leg is the whole row, which the list query already matched.
 */
export const getMatchedShares = async ({
  rows,
  filters,
  decimals,
}: {
  rows: { id: string; categoryId: RecordId | null; amount: Money; refAmount: Money }[];
  filters: LegFilters;
  decimals: number;
}): Promise<Map<string, MatchedShare>> => {
  const shares = new Map<string, MatchedShare>();
  if (!rows.length || !hasLegFilters({ filters })) return shares;

  const legsByTxId = await loadTransactionLegs({ rows, decimals, txTags: 'split-rows' });
  for (const [txId, legs] of legsByTxId) {
    if (!legs.some((leg) => leg.splitId)) continue;
    const matched = legs.filter((leg) => legMatchesFilters({ leg, filters }));
    shares.set(txId, {
      refMinor: matched.reduce((sum, leg) => sum + leg.minor, 0),
      amount: Money.sum(matched.map((leg) => leg.amount)),
    });
  }

  return shares;
};
