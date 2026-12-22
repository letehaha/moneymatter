import type { RecordId } from '@bt/shared/types';
import { Money } from '@common/types/money';
import TrackerCategories from '@models/tracker-categories.model';
import TrackerTags from '@models/tracker-tags.model';
import { loadTransactionLegs } from '@services/stats/category-allocation';

import type { TrackerRefundPair } from './refund-pairs';

/**
 * The legs each linked transaction contributes to a tracker. With rules on, a split transaction
 * counts only the legs whose category is a rule category or whose tags include a rule tag. A
 * transaction with no matching leg (hand-linked, or a stale rule link) counts whole.
 */
export const loadTrackerLegs = async ({
  tracker,
  transactions,
  decimals,
}: {
  tracker: { id: string; rulesEnabled: boolean };
  transactions: { id: string; categoryId: RecordId | null; amount: Money; refAmount: Money }[];
  /** Decimals of the base currency: the scale the legs' minor units are at. */
  decimals: number;
}) => {
  const [allLegsByTxId, ruleCategories, ruleTags] = await Promise.all([
    loadTransactionLegs({ rows: transactions, decimals, txTags: 'split-rows' }),
    tracker.rulesEnabled ? TrackerCategories.findAll({ where: { trackerId: tracker.id } }) : [],
    tracker.rulesEnabled ? TrackerTags.findAll({ where: { trackerId: tracker.id } }) : [],
  ]);
  const ruleCategoryIds = new Set<string>(ruleCategories.map((rule) => rule.categoryId));
  const ruleTagIds = new Set<string>(ruleTags.map((rule) => rule.tagId));
  const matchesRules = ({ categoryId, tagIds }: { categoryId: string | null; tagIds: string[] }) =>
    (categoryId !== null && ruleCategoryIds.has(categoryId)) || tagIds.some((id) => ruleTagIds.has(id));

  const legsByTxId = new Map(
    [...allLegsByTxId].map(([txId, legs]) => {
      const matched = legs.filter(matchesRules);
      return [txId, matched.length > 0 ? matched : legs] as const;
    }),
  );

  /**
   * The counted leg a refund nets against on its original side: the targeted split, else the
   * primary leg. A whole-transaction refund of a transaction without a primary leg counts while
   * every leg of it counts.
   */
  const resolveRefundTarget = ({ pair }: { pair: TrackerRefundPair }) => {
    const { originalTx } = pair;
    const countedLegs = legsByTxId.get(originalTx.id) ?? [];
    const targetLeg = countedLegs.find((leg) => leg.splitId === (pair.splitId ?? null));
    if (targetLeg) return { categoryId: targetLeg.categoryId, counted: true };

    const allLegs = allLegsByTxId.get(originalTx.id) ?? [];
    const countsWhole =
      !pair.splitId &&
      allLegs.length > 0 &&
      allLegs.every((leg) => leg.splitId !== null) &&
      countedLegs.length === allLegs.length;
    return { categoryId: originalTx.categoryId, counted: countsWhole };
  };

  return { legsByTxId, resolveRefundTarget };
};
