import {
  type PivotColumn,
  type PivotGranularity,
  type PivotMeasure,
  type PivotRowDimension,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { getBaseCurrency } from '@models/users-currencies.model';
import { createRootCategoryResolver, expandCategoryIdsWithDescendants } from '@services/categories/category-hierarchy';
import {
  AccessibleCategoryInfo,
  getAccessibleCategoryMap,
} from '@services/categories/get-accessible-category-map.service';
import { legCategoryWhere } from '@services/stats/stats-scope-filters';
import { statsTransactions } from '@services/stats/stats-transactions';
import { format } from 'date-fns';
import { Op } from 'sequelize';

import { buildBucketLookup } from '../utils';
import { generatePivotBuckets, getBucketKey, getBucketLabel } from './buckets';
import { getPivotStrategy } from './dimensions';
import type { PivotReportResultMinor, PivotReportRowMinor } from './rows';

export type { PivotReportResultMinor } from './rows';

interface GetPivotReportParams {
  userId: number;
  from: string;
  to: string;
  granularity: PivotGranularity;
  rowDimension: PivotRowDimension;
  measure: PivotMeasure;
  accountIds?: string[];
  categoryIds?: string[];
  payeeIds?: string[];
  includeTransfers?: boolean;
  /** Decimals of the base currency: the scale the returned amounts are summed at (minor units). */
  decimals: number;
  /** IANA zone whose calendar days bound the range and the columns. Defaults to UTC. */
  timezone?: string;
}

/**
 * Cross-tabs a row dimension (category / subcategory / payee / tag) against a time dimension,
 * summing `refAmount` (base currency) into integer minor units. Split transactions are distributed and
 * refunds are netted across every dimension on whichever side the report measures, in that leg's
 * own bucket when the leg is in the report — a refunded amount never counts as spend or as income,
 * so an income report minus an expense report nets each refund exactly once.
 *
 * Per-dimension aggregation, assembly and hydration live behind a `PivotDimensionStrategy`
 * (see `./dimensions`); this orchestrator only owns the shared query, bucketing and totals.
 */
export const getPivotReport = async ({
  userId,
  from,
  to,
  granularity,
  rowDimension,
  measure,
  accountIds,
  categoryIds,
  payeeIds,
  includeTransfers,
  decimals,
  timezone = 'UTC',
}: GetPivotReportParams): Promise<PivotReportResultMinor> => {
  const buckets = generatePivotBuckets({ from, to, granularity });
  const columnKeys = buckets.map((bucket) => getBucketKey({ periodStart: bucket.periodStart, granularity }));

  const { categories: allCategories, byId } = await getAccessibleCategoryMap({ userId });
  // Row keys are plain strings (category ids + synthetic buckets like 'uncategorized'), so look
  // categories up by string. The underlying keys are still branded RecordIds.
  const categoryMap: Map<string, AccessibleCategoryInfo> = byId;
  const getRootCategoryId = createRootCategoryResolver({ byId: categoryMap });

  // Expand a categoryIds filter to include every descendant, so selecting a parent category also
  // matches transactions filed directly under its subcategories.
  let expandedCategoryIds: string[] | undefined;
  if (categoryIds && categoryIds.length > 0) {
    expandedCategoryIds = expandCategoryIdsWithDescendants({
      categoryIds,
      categories: allCategories,
      byId: categoryMap,
    });
  }

  const strategy = getPivotStrategy({ rowDimension });
  const side = TRANSACTION_TYPES[measure];

  // The report is money that moved, so planned rows are out with no way to opt back in.
  // Refunds are netted per dimension by the strategies, not by the read model.
  const { rows: transactions } = await statsTransactions({
    access: { accessibleTo: userId },
    planned: 'exclude',
    refunds: 'ignore',
    transfers: includeTransfers ? 'include' : 'exclude',
    // With transfers in, the loan leg shows next to the cash leg, so the cash leg stays whole.
    ...(includeTransfers ? { loanPrincipal: 'gross' as const } : { loanPrincipal: 'per-payment' as const, decimals }),
    window: { from, to, timezone },
    where: {
      transactionType: side,
      ...(accountIds && accountIds.length > 0 ? { accountId: { [Op.in]: accountIds } } : {}),
      ...(payeeIds && payeeIds.length > 0 ? { payeeId: { [Op.in]: payeeIds } } : {}),
      ...(expandedCategoryIds?.length ? { [Op.and]: [legCategoryWhere({ categoryIds: expandedCategoryIds })] } : {}),
    },
    include: strategy.buildInclude(),
    attributes: [
      'id',
      'time',
      'amount',
      'refAmount',
      'transactionType',
      'categoryId',
      'payeeId',
      'accountId',
      'refundLinked',
    ],
  });

  // rowKey -> (columnKey -> minor units). Filled by the dimension strategy.
  const cellData = new Map<string, Map<string, number>>();
  const addCell = ({ rowKey, columnKey, minor }: { rowKey: string; columnKey: string; minor: number }): void => {
    let columns = cellData.get(rowKey);
    if (!columns) {
      columns = new Map<string, number>();
      cellData.set(rowKey, columns);
    }
    columns.set(columnKey, (columns.get(columnKey) ?? 0) + minor);
  };

  const lookupBucket = buildBucketLookup({ buckets, timezone });
  const bucketIndexForTime = (time: Date): number => lookupBucket({ transactionTime: time });

  await strategy.aggregate({
    transactions,
    columnKeys,
    bucketIndexForTime,
    categoryMap,
    getRootCategoryId,
    side,
    cellData,
    addCell,
    decimals,
    legFilters: { categoryIds: expandedCategoryIds },
  });

  const rows: PivotReportRowMinor[] = strategy.assembleRows({ cellData, categoryMap, getRootCategoryId });

  // Column totals sum only top-level rows (parents already roll up their children) to avoid
  // double counting.
  const columnTotals: Record<string, number> = {};
  for (const columnKey of columnKeys) columnTotals[columnKey] = 0;
  for (const row of rows) {
    if (row.kind === 'child') continue;
    for (const [columnKey, minor] of Object.entries(row.values)) {
      columnTotals[columnKey] = (columnTotals[columnKey] ?? 0) + minor;
    }
  }
  let grandTotal = 0;
  for (const columnKey of columnKeys) grandTotal += columnTotals[columnKey]!;

  const columns: PivotColumn[] = buckets.map((bucket, index) => ({
    key: columnKeys[index]!,
    periodStart: format(bucket.periodStart, 'yyyy-MM-dd'),
    periodEnd: format(bucket.periodEnd, 'yyyy-MM-dd'),
    label: getBucketLabel({ periodStart: bucket.periodStart, granularity }),
  }));

  // A user who has not picked a base currency yet gets an empty code, never a guessed one.
  const baseCurrency = (await getBaseCurrency({ userId }))?.currencyCode ?? '';

  if (strategy.hydrate) await strategy.hydrate({ userId, rows });

  return { columns, rows, columnTotals, grandTotal, currencyCode: baseCurrency };
};
