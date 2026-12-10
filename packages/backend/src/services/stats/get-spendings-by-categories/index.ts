import {
  type GetSpendingsByCategoriesByTypeReturnType,
  type GetSpendingsByCategoriesReturnType,
  type MonthlySpendingsByCategoriesByType,
  type RecordId,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import {
  expandCategoryIdsWithDescendants,
  getRootCategoryId as resolveRootCategoryId,
} from '@services/categories/category-hierarchy';
import {
  AccessibleCategoryInfo,
  getAccessibleCategoryMap,
} from '@services/categories/get-accessible-category-map.service';
import { withTransaction } from '@services/common/with-transaction';
import type { StatsScopeFilters } from '@services/stats/stats-scope-filters';
import { format } from 'date-fns';

import { CategoryAllocations, computeCategoryAllocations } from '../category-allocation';
import { getExpensesHistory } from '../get-expenses-history';
import { findBucketIndex, generatePeriodBuckets } from '../utils';

interface GetSpendingsByCategoriesParams extends StatsScopeFilters {
  userId: number;
  from?: string;
  to?: string;
  categoryIds?: string[];
  transactionType?: TRANSACTION_TYPES;
  /**
   * Categories the caller has hidden. Expanded to descendants here, because the list is a
   * snapshot saved in the widget config: a subcategory added after that save is still part of
   * its hidden parent.
   */
  excludedCategoryIds?: string[];
  /** Drops pending planned rows, leaving only money that actually moved. */
  excludePlanned?: boolean;
  /** Decimals of the base currency: the scale the returned amounts are summed at (minor units). */
  decimals: number;
  /** IANA zone whose calendar days bound the range and the months. Defaults to UTC. */
  timezone?: string;
}

const loadCategoryAllocations = async ({ decimals, ...params }: GetSpendingsByCategoriesParams) => {
  const transactions = await getExpensesHistory({ ...params, decimals });

  // Split distribution + refund netting is shared with the pivot report; this service only
  // differs in how the resulting per-category legs are grouped (see `groupAllocations`).
  const [allocations, { categories, byId }] = await Promise.all([
    computeCategoryAllocations({
      transactions,
      applyRefunds: true,
      decimals,
      refundSide: params.transactionType,
      filters: { tagIds: params.tagIds, excludedTagIds: params.excludedTagIds },
    }),
    getAccessibleCategoryMap({ userId: params.userId }),
  ]);

  // Hiding a parent hides everything under it, including subcategories created after the caller
  // saved the exclusion list.
  const excludedCategoryIds =
    params.excludedCategoryIds && params.excludedCategoryIds.length > 0
      ? expandCategoryIdsWithDescendants({ categoryIds: params.excludedCategoryIds, categories, byId })
      : [];

  return { allocations, categories, excludedCategoryIds };
};

/**
 * Wrapped in a transaction so the expenses read and the allocation/category-map
 * fan-out below share one pinned Postgres connection instead of a pool checkout
 * per query — checkouts from a drained pool trigger slow physical `pg.connect`
 * mid-request.
 */
export const getSpendingsByCategories = withTransaction(
  async (params: GetSpendingsByCategoriesParams): Promise<GetSpendingsByCategoriesReturnType> => {
    const { allocations, categories, excludedCategoryIds } = await loadCategoryAllocations(params);

    return groupAllocations({
      categories,
      allocations,
      selectedCategoryIds: params.categoryIds,
      excludedCategoryIds,
    });
  },
);

type MonthlyParams = GetSpendingsByCategoriesParams & { from: string; to: string };

/** Same as `getSpendingsByCategories`, grouped separately for every calendar month in the range. */
const getMonthlySpendingsByCategories = withTransaction(
  async (params: MonthlyParams): Promise<{ month: string; spendings: GetSpendingsByCategoriesReturnType }[]> => {
    const { allocations, categories, excludedCategoryIds } = await loadCategoryAllocations(params);

    const buckets = generatePeriodBuckets({ from: params.from, to: params.to, granularity: 'monthly' });
    const byBucket = buckets.map((): CategoryAllocations => ({ base: [], refunds: [] }));
    for (const side of ['base', 'refunds'] as const) {
      for (const leg of allocations[side]) {
        byBucket[findBucketIndex({ transactionTime: leg.time, buckets, timezone: params.timezone })]?.[side].push(leg);
      }
    }

    return buckets.map(({ periodStart }, index) => ({
      month: format(periodStart, 'yyyy-MM'),
      spendings: groupAllocations({
        categories,
        allocations: byBucket[index]!,
        selectedCategoryIds: params.categoryIds,
        excludedCategoryIds,
      }),
    }));
  },
);

const mergeByType = ({
  expenseByCategory,
  incomeByCategory,
}: {
  expenseByCategory: GetSpendingsByCategoriesReturnType;
  incomeByCategory: GetSpendingsByCategoriesReturnType;
}): GetSpendingsByCategoriesByTypeReturnType => {
  const result: GetSpendingsByCategoriesByTypeReturnType = {};

  for (const categoryId of new Set([
    ...Object.keys(expenseByCategory),
    ...Object.keys(incomeByCategory),
  ]) as Set<RecordId>) {
    const expenseBucket = expenseByCategory[categoryId];
    const incomeBucket = incomeByCategory[categoryId];
    // A category present in either map always carries name/color; prefer whichever exists.
    const meta = expenseBucket ?? incomeBucket!;

    result[categoryId] = {
      name: meta.name,
      color: meta.color,
      income: incomeBucket?.amount ?? 0,
      expense: expenseBucket?.amount ?? 0,
    };
  }

  return result;
};

/**
 * Same category grouping as `getSpendingsByCategories`, but split into per-category
 * income and expense buckets in a single response. The category-spending-tracker widget
 * needs both directions per category (to show net = income - expense); returning them
 * together lets it issue one request instead of one per transaction type.
 *
 * Runs the two type-scoped computations concurrently and merges by category, so the
 * refund/split adjustment logic stays shared and untouched.
 */
export async function getSpendingsByCategoriesByType(
  params: Omit<GetSpendingsByCategoriesParams, 'transactionType'>,
): Promise<GetSpendingsByCategoriesByTypeReturnType> {
  const [expenseByCategory, incomeByCategory] = await Promise.all([
    getSpendingsByCategories({ ...params, transactionType: TRANSACTION_TYPES.expense }),
    getSpendingsByCategories({ ...params, transactionType: TRANSACTION_TYPES.income }),
  ]);

  return mergeByType({ expenseByCategory, incomeByCategory });
}

/** Per-type spendings for every calendar month in the range, oldest first. */
export async function getMonthlySpendingsByCategoriesByType(
  params: Omit<MonthlyParams, 'transactionType'>,
): Promise<MonthlySpendingsByCategoriesByType> {
  const [expenseMonths, incomeMonths] = await Promise.all([
    getMonthlySpendingsByCategories({ ...params, transactionType: TRANSACTION_TYPES.expense }),
    getMonthlySpendingsByCategories({ ...params, transactionType: TRANSACTION_TYPES.income }),
  ]);

  const incomeByMonth = new Map(incomeMonths.map(({ month, spendings }) => [month, spendings]));

  return expenseMonths.map(({ month, spendings }) => ({
    month,
    categories: mergeByType({ expenseByCategory: spendings, incomeByCategory: incomeByMonth.get(month) ?? {} }),
  }));
}

/**
 * Rolls the flat category-allocation legs up into the shape this report returns.
 *
 * Grouping depends on the request: with no `selectedCategoryIds` every leg rolls up to its root
 * category; with a selection each leg rolls up to its nearest selected ancestor (and every
 * selected category is seeded to 0 so it always shows). A refund leg only subtracts when its
 * group already received spend, so it never conjures a phantom negative row.
 *
 * `excludedCategoryIds` drops legs one by one rather than filtering the query: a split whose own
 * category stays visible must still count even when its transaction's primary category is hidden,
 * and an uncategorized row must never be swept out along with them.
 */
function groupAllocations({
  categories,
  allocations,
  selectedCategoryIds,
  excludedCategoryIds,
}: {
  categories: AccessibleCategoryInfo[];
  allocations: CategoryAllocations;
  selectedCategoryIds?: string[];
  /** Already expanded to descendants by the caller. */
  excludedCategoryIds: string[];
}): GetSpendingsByCategoriesReturnType {
  const categoryMap = new Map<string, AccessibleCategoryInfo>(categories.map((cat) => [cat.id, cat]));
  const result: GetSpendingsByCategoriesReturnType = {};
  const selectedSet = selectedCategoryIds ? new Set<string>(selectedCategoryIds) : null;
  const excludedSet = new Set<string>(excludedCategoryIds);

  // Cache category -> group id to avoid repeated hierarchy walks.
  const groupCache = new Map<string, string | null>();

  const getRootId = (categoryId: string): string => {
    const cached = groupCache.get(categoryId);
    if (cached !== undefined) return cached!;
    const rootId = resolveRootCategoryId({ categoryId, byId: categoryMap });
    groupCache.set(categoryId, rootId);
    return rootId;
  };

  // Nearest selected ancestor (including self), or null when none is selected.
  const getSelectedGroupId = (categoryId: string): string | null => {
    const cached = groupCache.get(categoryId);
    if (cached !== undefined) return cached;

    const visited: string[] = [];
    let current = categoryId;
    while (true) {
      visited.push(current);
      if (selectedSet!.has(current)) {
        for (const v of visited) groupCache.set(v, current);
        return current;
      }
      const cat = categoryMap.get(current);
      if (!cat || cat.parentId === null) break;
      current = cat.parentId;
    }

    for (const v of visited) groupCache.set(v, null);
    return null;
  };

  const getGroupId = (categoryId: string): string | null =>
    selectedSet ? getSelectedGroupId(categoryId) : getRootId(categoryId);

  // Pre-seed every selected category so it appears even with no matching spend. A hidden one is
  // left out, so selecting a category and hiding it does not resurrect it as an empty row.
  if (selectedSet) {
    for (const catId of selectedSet) {
      if (excludedSet.has(catId)) continue;
      const cat = categoryMap.get(catId);
      result[catId] = { amount: 0, name: cat ? cat.name : 'Unknown', color: cat ? cat.color : '#000000' };
    }
  }

  for (const leg of allocations.base) {
    if (leg.categoryId === null || excludedSet.has(leg.categoryId)) continue;
    const groupId = getGroupId(leg.categoryId);
    if (groupId === null) continue;

    const existing = result[groupId];
    if (existing) {
      existing.amount += leg.minor;
    } else {
      const groupCategory = categoryMap.get(groupId);
      result[groupId] = {
        amount: leg.minor,
        name: groupCategory ? groupCategory.name : 'Unknown',
        color: groupCategory ? groupCategory.color : '#000000',
      };
    }
  }

  for (const leg of allocations.refunds) {
    if (leg.categoryId === null || excludedSet.has(leg.categoryId)) continue;
    const groupId = getGroupId(leg.categoryId);
    if (groupId === null) continue;

    // `leg.minor` is already negative. A group refunded past its own spend reports 0 — the response carries
    // expense magnitudes, and a negative one renders as an invisible donut slice that still
    // drags the centre total down.
    const existing = result[groupId];
    if (existing) existing.amount = Math.max(0, existing.amount + leg.minor);
  }

  return result;
}
