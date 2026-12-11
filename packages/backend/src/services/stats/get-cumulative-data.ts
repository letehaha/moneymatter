import { hasLegFilters } from '@bt/shared/transactions/leg-filters';
import {
  type CumulativeMetric,
  type CumulativeMonthData,
  type CumulativePeriodData,
  type GetCumulativeResponse,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { toZonedWallClock } from '@common/utils/date';
import { expandCategoryIdsWithDescendants } from '@services/categories/category-hierarchy';
import { getAccessibleCategoryMap } from '@services/categories/get-accessible-category-map.service';
import { computeCategoryAllocations, refundLegs } from '@services/stats/category-allocation';
import { type StatsScopeFilters, buildStatsScopeWhere, legCategoryWhere } from '@services/stats/stats-scope-filters';
import { statsTransactions } from '@services/stats/stats-transactions';
import {
  addMonths,
  differenceInMonths,
  endOfMonth,
  format,
  getMonth,
  getYear,
  isBefore,
  isEqual,
  parseISO,
  startOfMonth,
  subMonths,
} from 'date-fns';
import { Op } from 'sequelize';

interface GetCumulativeDataParams extends StatsScopeFilters {
  userId: number;
  from: string;
  to: string;
  metric: CumulativeMetric;
  categoryIds?: string[];
  /** Expanded to descendants before the query, so hiding a parent hides its children. */
  excludedCategoryIds?: string[];
  /** Decimals of the base currency: the scale the returned amounts are summed at (minor units). */
  decimals: number;
  /** IANA zone whose calendar days bound the range and the months. Defaults to UTC. */
  timezone?: string;
}

/** Both category id lists are already expanded to descendants. */
interface PeriodDataParams extends Omit<GetCumulativeDataParams, 'categoryIds' | 'excludedCategoryIds'> {
  includeCategoryIds?: string[];
  excludeCategoryIds?: string[];
  timezone: string;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Fetches cumulative data for a date range, calculating running totals per month.
 * Returns data for both the requested period and the immediately preceding period for comparison.
 * (Period-over-Period comparison: e.g., Aug-Oct compared to May-Jul)
 */
export const getCumulativeData = async ({
  userId,
  from,
  to,
  metric,
  accountId,
  accountIds,
  payeeIds,
  excludedPayeeIds,
  tagIds,
  excludedTagIds,
  categoryIds,
  excludedCategoryIds,
  decimals,
  timezone = 'UTC',
}: GetCumulativeDataParams): Promise<GetCumulativeResponse> => {
  // Use parseISO for consistent date parsing (treats dates as local time, not UTC)
  const fromDate = parseISO(from);
  const toDate = parseISO(to);

  // Calculate period length in months (add 1 because both ends are inclusive)
  const periodLengthMonths = differenceInMonths(startOfMonth(toDate), startOfMonth(fromDate)) + 1;

  // Calculate the immediately preceding period of the same length
  // e.g., if selected Aug-Oct (3 months), previous period is May-Jul (3 months before)
  const prevFromDate = subMonths(fromDate, periodLengthMonths);
  const prevToDate = subMonths(toDate, periodLengthMonths);
  const prevFrom = format(prevFromDate, 'yyyy-MM-dd');
  const prevTo = format(prevToDate, 'yyyy-MM-dd');

  let includeCategoryIds: string[] | undefined;
  let excludeCategoryIds: string[] | undefined;

  if (categoryIds?.length || excludedCategoryIds?.length) {
    const { categories, byId } = await getAccessibleCategoryMap({ userId });

    if (categoryIds?.length) {
      includeCategoryIds = expandCategoryIdsWithDescendants({ categoryIds, categories, byId });
    }
    if (excludedCategoryIds?.length) {
      excludeCategoryIds = expandCategoryIdsWithDescendants({ categoryIds: excludedCategoryIds, categories, byId });
    }
  }

  const scope = {
    accountId,
    accountIds,
    payeeIds,
    excludedPayeeIds,
    tagIds,
    excludedTagIds,
    includeCategoryIds,
    excludeCategoryIds,
  };

  const currentPeriodData = await getPeriodData({ userId, from, to, metric, decimals, timezone, ...scope });

  const previousPeriodData = await getPeriodData({
    userId,
    from: prevFrom,
    to: prevTo,
    metric,
    decimals,
    timezone,
    ...scope,
  });

  // Calculate period-over-period percent change
  let percentChange = 0;
  if (previousPeriodData.total !== 0) {
    percentChange = Math.round(
      ((currentPeriodData.total - previousPeriodData.total) / Math.abs(previousPeriodData.total)) * 100,
    );
  } else if (currentPeriodData.total > 0) {
    percentChange = 100;
  } else if (currentPeriodData.total < 0) {
    percentChange = -100;
  }

  return {
    currentPeriod: currentPeriodData,
    previousPeriod: previousPeriodData,
    percentChange,
  };
};

// year-monthIndex (0-11)
const monthKeyFor = ({ time }: { time: Date }) => `${getYear(time)}-${getMonth(time)}`;

async function getPeriodData({
  userId,
  from,
  to,
  metric,
  accountId,
  accountIds,
  payeeIds,
  excludedPayeeIds,
  tagIds,
  excludedTagIds,
  includeCategoryIds,
  excludeCategoryIds,
  decimals,
  timezone,
}: PeriodDataParams): Promise<CumulativePeriodData> {
  // Use parseISO for consistent date parsing (treats dates as local time, not UTC)
  const fromDate = parseISO(from);
  const toDate = parseISO(to);
  const now = toZonedWallClock({ date: new Date(), timezone });

  // Limit 'to' date to current month if it's in the future
  const effectiveToDate = toDate > now ? endOfMonth(now) : toDate;
  const effectiveTo = format(effectiveToDate, 'yyyy-MM-dd');

  const { rows: transactions, refundPairs } = await statsTransactions({
    access: { accessibleTo: userId },
    planned: 'exclude',
    refunds: 'net',
    includeRefundTags: Boolean(tagIds?.length || excludedTagIds?.length),
    loanPrincipal: 'per-payment',
    decimals,
    window: { from, to: effectiveTo, timezone },
    where: {
      [Op.and]: [
        { transactionType: { [Op.in]: [TRANSACTION_TYPES.income, TRANSACTION_TYPES.expense] } },
        ...(includeCategoryIds?.length ? [legCategoryWhere({ categoryIds: includeCategoryIds })] : []),
        ...buildStatsScopeWhere({ accountId, accountIds, payeeIds, excludedPayeeIds, tagIds, excludedTagIds }),
      ],
    },
    attributes: ['id', 'time', 'amount', 'refAmount', 'transactionType', 'categoryId', 'refundLinked'],
  });

  const txMonthKey = ({ time }: { time: Date }) => monthKeyFor({ time: toZonedWallClock({ date: time, timezone }) });

  // Build a map of year-month to aggregate values
  const monthlyDataMap = new Map<string, { income: number; expenses: number }>();
  const addToMonth = ({ time, minor, isIncome }: { time: Date; minor: number; isIncome: boolean }) => {
    const monthKey = txMonthKey({ time });
    const monthEntry = monthlyDataMap.get(monthKey) ?? { income: 0, expenses: 0 };
    if (isIncome) monthEntry.income += minor;
    else monthEntry.expenses += minor;
    monthlyDataMap.set(monthKey, monthEntry);
  };
  const addBase = ({
    time,
    minor,
    transactionType,
  }: {
    time: Date;
    minor: number;
    transactionType: TRANSACTION_TYPES;
  }) =>
    transactionType === TRANSACTION_TYPES.income
      ? addToMonth({ time, minor, isIncome: true })
      : addToMonth({ time, minor: Math.abs(minor), isIncome: false });

  // Category and tag filters keep only the matching parts of a split transaction.
  const filters = { categoryIds: includeCategoryIds, tagIds, excludedTagIds };
  const excludedCategorySet = new Set(excludeCategoryIds ?? []);
  const keepLeg = ({ categoryId }: { categoryId: string | null }) =>
    !categoryId || !excludedCategorySet.has(categoryId);

  let countedTxIds: Set<string> | undefined;
  if (hasLegFilters({ filters }) || excludedCategorySet.size > 0) {
    const { base } = await computeCategoryAllocations({ transactions, applyRefunds: false, decimals, filters });
    countedTxIds = new Set(base.map((leg) => leg.transactionId));
    for (const leg of base) {
      if (keepLeg(leg)) addBase({ time: leg.time, minor: leg.minor, transactionType: leg.transactionType });
    }
  } else {
    for (const tx of transactions) {
      addBase({
        time: new Date(tx.time),
        minor: tx.refAmount.toMinorUnits({ decimals }),
        transactionType: tx.transactionType,
      });
    }
  }

  // Refunded money was neither spent nor earned.
  for (const leg of refundLegs({ pairs: refundPairs, side: TRANSACTION_TYPES.expense, filters, countedTxIds })) {
    if (keepLeg(leg)) addToMonth({ time: leg.time, minor: leg.minor, isIncome: false });
  }
  for (const leg of refundLegs({ pairs: refundPairs, side: TRANSACTION_TYPES.income, filters, countedTxIds })) {
    if (keepLeg(leg)) addToMonth({ time: leg.time, minor: leg.minor, isIncome: true });
  }

  // Build cumulative data based on metric
  const data: CumulativeMonthData[] = [];
  let cumulativeValue = 0;

  // Iterate through each month in the range using date-fns for safe date iteration
  let currentMonth = startOfMonth(fromDate);
  const lastMonth = startOfMonth(effectiveToDate);
  const nowMonth = startOfMonth(now);
  let monthCounter = 1;

  while (isBefore(currentMonth, lastMonth) || isEqual(currentMonth, lastMonth)) {
    // Don't include months in the future
    if (isBefore(nowMonth, currentMonth)) {
      break;
    }

    const monthKey = monthKeyFor({ time: currentMonth });
    const monthData = monthlyDataMap.get(monthKey) || { income: 0, expenses: 0 };
    // getMonth() returns 0-11, which always maps to a valid MONTH_LABELS index
    const monthLabel = MONTH_LABELS[getMonth(currentMonth)]!;

    let periodValue = 0;

    switch (metric) {
      case 'income':
        periodValue = monthData.income;
        break;
      case 'expenses':
        periodValue = monthData.expenses;
        break;
      case 'savings':
        periodValue = monthData.income - monthData.expenses;
        break;
    }

    cumulativeValue += periodValue;

    data.push({
      month: monthCounter,
      monthLabel,
      value: cumulativeValue,
      periodValue,
    });

    // Move to next month using date-fns (safe, no mutation)
    currentMonth = addMonths(currentMonth, 1);
    monthCounter++;
  }

  // Use the year from the 'from' date as the period identifier
  return {
    year: getYear(fromDate),
    data,
    total: cumulativeValue,
  };
}
