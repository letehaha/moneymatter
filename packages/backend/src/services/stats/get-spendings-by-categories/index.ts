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

import {
  CategoryAllocations,
  computeCategoryAllocations,
  refundLegs,
  resolveRefundPairs,
} from '../category-allocation';
import { getExpensesHistory } from '../get-expenses-history';
import { recurringLegs } from '../recurring-legs';
import { type BucketLookupFn, buildBucketLookup, generatePeriodBuckets } from '../utils';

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
  /** Adds projected subscription payments from today on, as if they were rows. Needs `to`. */
  includeRecurring?: boolean;
  /** Decimals of the base currency: the scale the returned amounts are summed at (minor units). */
  decimals: number;
  /** IANA zone whose calendar days bound the range and the months. Defaults to UTC. */
  timezone?: string;
}

const loadCategoryAllocationsByType = async <T extends TRANSACTION_TYPES>({
  decimals,
  transactionTypes,
  ...params
}: Omit<GetSpendingsByCategoriesParams, 'transactionType'> & {
  transactionTypes: readonly [T, ...T[]];
}) => {
  const { categoryIds, includeRecurring, ...historyParams } = params;

  let categories: AccessibleCategoryInfo[];
  let byId: Map<RecordId, AccessibleCategoryInfo>;
  let transactions: Awaited<ReturnType<typeof getExpensesHistory>>;
  let expandedCategoryIds: string[] | undefined;

  if (categoryIds && categoryIds.length > 0) {
    // Load categories first so selected parents can be expanded to descendants and pushed into SQL.
    ({ categories, byId } = await getAccessibleCategoryMap({ userId: params.userId }));
    expandedCategoryIds = expandCategoryIdsWithDescendants({ categoryIds, categories, byId });
    transactions = await getExpensesHistory({
      ...historyParams,
      expandedCategoryIds,
      transactionTypes,
      decimals,
    });
  } else {
    [transactions, { categories, byId }] = await Promise.all([
      getExpensesHistory({ ...historyParams, transactionTypes, decimals }),
      getAccessibleCategoryMap({ userId: params.userId }),
    ]);
  }

  // Hiding a parent hides everything under it, including subcategories created after the caller
  // saved the exclusion list.
  const excludedCategoryIds =
    params.excludedCategoryIds && params.excludedCategoryIds.length > 0
      ? expandCategoryIdsWithDescendants({ categoryIds: params.excludedCategoryIds, categories, byId })
      : [];

  const allocationsByType = Object.fromEntries(
    transactionTypes.map((type) => [type, { base: [], refunds: [] } as CategoryAllocations]),
  ) as Record<T, CategoryAllocations>;

  const filters = { tagIds: params.tagIds, excludedTagIds: params.excludedTagIds };

  if (transactions.length > 0) {
    const needsTxTags = Boolean(filters.tagIds?.length || filters.excludedTagIds?.length);

    // Single pass for split legs and refund pairs across all requested transaction types.
    const [{ base }, refundPairs] = await Promise.all([
      computeCategoryAllocations({ transactions, applyRefunds: false, decimals, filters }),
      resolveRefundPairs({ transactions, decimals, includeTags: needsTxTags }),
    ]);

    for (const leg of base) {
      const entry = allocationsByType[leg.transactionType as T];
      if (entry) entry.base.push(leg);
    }

    for (const type of transactionTypes) {
      const entry = allocationsByType[type];
      const countedTxIds = new Set(entry.base.map((leg) => leg.transactionId));
      entry.refunds = refundLegs({ pairs: refundPairs, side: type, filters, countedTxIds }).map((leg) => ({
        ...leg,
        transactionType: type,
      }));
    }
  }

  // An open-ended range has no last day to project to, so it gets no recurring legs.
  if (includeRecurring && params.to) {
    const legs = await recurringLegs({
      ...params,
      to: params.to,
      timezone: params.timezone ?? 'UTC',
      decimals,
      coveringPlannedIds: transactions.filter((tx) => tx.isPlanned).map((tx) => tx.id),
      transactionTypes,
      filters: { ...filters, categoryIds: expandedCategoryIds },
    });
    for (const leg of legs) {
      const entry = allocationsByType[leg.transactionType as T];
      if (entry) entry.base.push(leg);
    }
  }

  return { allocationsByType, categories, excludedCategoryIds };
};

/**
 * Wrapped in a transaction so the expenses read and the allocation/category-map
 * fan-out below share one pinned Postgres connection instead of a pool checkout
 * per query — checkouts from a drained pool trigger slow physical `pg.connect`
 * mid-request.
 */
export const getSpendingsByCategories = withTransaction(
  async ({
    transactionType = TRANSACTION_TYPES.expense,
    ...params
  }: GetSpendingsByCategoriesParams): Promise<GetSpendingsByCategoriesReturnType> => {
    const { allocationsByType, categories, excludedCategoryIds } = await loadCategoryAllocationsByType({
      ...params,
      transactionTypes: [transactionType],
    });

    return groupAllocations({
      categories,
      allocations: allocationsByType[transactionType],
      selectedCategoryIds: params.categoryIds,
      excludedCategoryIds,
    });
  },
);

type MonthlyParams = GetSpendingsByCategoriesParams & { from: string; to: string };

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

const groupAllocationsByType = ({
  categories,
  expense,
  income,
  selectedCategoryIds,
  excludedCategoryIds,
}: {
  categories: AccessibleCategoryInfo[];
  expense: CategoryAllocations;
  income: CategoryAllocations;
  selectedCategoryIds?: string[];
  excludedCategoryIds: string[];
}): GetSpendingsByCategoriesByTypeReturnType =>
  mergeByType({
    expenseByCategory: groupAllocations({
      categories,
      allocations: expense,
      selectedCategoryIds,
      excludedCategoryIds,
    }),
    incomeByCategory: groupAllocations({
      categories,
      allocations: income,
      selectedCategoryIds,
      excludedCategoryIds,
    }),
  });

/**
 * Same category grouping as `getSpendingsByCategories`, but split into per-category
 * income and expense buckets in a single response. The category-spending-tracker widget
 * needs both directions per category (to show net = income - expense); loading both types
 * in a single pass avoids repeating transaction, split, refund, and category-map queries.
 */
export const getSpendingsByCategoriesByType = withTransaction(
  async (
    params: Omit<GetSpendingsByCategoriesParams, 'transactionType'>,
  ): Promise<GetSpendingsByCategoriesByTypeReturnType> => {
    const { allocationsByType, categories, excludedCategoryIds } = await loadCategoryAllocationsByType({
      ...params,
      transactionTypes: [TRANSACTION_TYPES.expense, TRANSACTION_TYPES.income],
    });

    return groupAllocationsByType({
      categories,
      expense: allocationsByType[TRANSACTION_TYPES.expense],
      income: allocationsByType[TRANSACTION_TYPES.income],
      selectedCategoryIds: params.categoryIds,
      excludedCategoryIds,
    });
  },
);

const bucketAllocations = ({
  allocations,
  bucketCount,
  lookupBucket,
}: {
  allocations: CategoryAllocations;
  bucketCount: number;
  lookupBucket: BucketLookupFn;
}): CategoryAllocations[] => {
  const byBucket = Array.from({ length: bucketCount }, (): CategoryAllocations => ({ base: [], refunds: [] }));
  for (const side of ['base', 'refunds'] as const) {
    for (const leg of allocations[side]) {
      byBucket[lookupBucket({ transactionTime: leg.time })]?.[side].push(leg);
    }
  }
  return byBucket;
};

/** Per-type spendings for every calendar month in the range, oldest first. */
export const getMonthlySpendingsByCategoriesByType = withTransaction(
  async (params: Omit<MonthlyParams, 'transactionType'>): Promise<MonthlySpendingsByCategoriesByType> => {
    const { allocationsByType, categories, excludedCategoryIds } = await loadCategoryAllocationsByType({
      ...params,
      transactionTypes: [TRANSACTION_TYPES.expense, TRANSACTION_TYPES.income],
    });

    const buckets = generatePeriodBuckets({ from: params.from, to: params.to, granularity: 'monthly' });
    const lookupBucket = buildBucketLookup({ buckets, timezone: params.timezone });

    const expenseByBucket = bucketAllocations({
      allocations: allocationsByType[TRANSACTION_TYPES.expense],
      bucketCount: buckets.length,
      lookupBucket,
    });
    const incomeByBucket = bucketAllocations({
      allocations: allocationsByType[TRANSACTION_TYPES.income],
      bucketCount: buckets.length,
      lookupBucket,
    });

    return buckets.map(({ periodStart }, index) => ({
      month: format(periodStart, 'yyyy-MM'),
      categories: groupAllocationsByType({
        categories,
        expense: expenseByBucket[index]!,
        income: incomeByBucket[index]!,
        selectedCategoryIds: params.categoryIds,
        excludedCategoryIds,
      }),
    }));
  },
);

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
