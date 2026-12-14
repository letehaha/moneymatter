import { BudgetPlanLineTransactions, BudgetPlanPeriodTransactions, RecordId } from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { minorUnitsToApiDecimal } from '@common/types/money';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import { getTransactionsByIds } from '@services/transactions/get-by-ids';

import { getPlanPeriodTransactionActivity } from './activity/get-plan-activity';
import { findPlan } from './find-plan';
import { ensurePeriods } from './periods/ensure-periods';
import { loadLineOwnerResolver } from './validate-line-categories';

type Transaction = Awaited<ReturnType<typeof getTransactionsByIds>>[number];

export const pageTransactionActivity = async ({
  rows,
  includesCategory,
  userId,
  decimals,
  limit,
  offset,
}: {
  rows: Awaited<ReturnType<typeof getPlanPeriodTransactionActivity>>;
  includesCategory: (categoryId: string | null) => boolean;
  userId: number;
  decimals: number;
  limit: number;
  offset: number;
}): Promise<BudgetPlanPeriodTransactions<Transaction>> => {
  const byTransaction = new Map<RecordId, { time: Date; activity: number }>();
  for (const row of rows) {
    if (!includesCategory(row.categoryId)) continue;
    const entry = byTransaction.get(row.transactionId) ?? { time: row.time, activity: 0 };
    entry.activity += row.activity;
    byTransaction.set(row.transactionId, entry);
  }

  const ids = [...byTransaction.entries()]
    .filter(([, entry]) => entry.activity !== 0)
    .toSorted(([idA, a], [idB, b]) => b.time.getTime() - a.time.getTime() || idB.localeCompare(idA))
    .map(([id]) => id);
  const page = ids.slice(offset, offset + limit);
  const fetched = new Map((await getTransactionsByIds({ userId, ids: page })).map((tx) => [tx.id, tx]));
  const transactions = page.flatMap((id) => fetched.get(id) ?? []);
  const activity = Object.fromEntries(
    page
      .filter((id) => fetched.has(id))
      .map((id) => [id, minorUnitsToApiDecimal({ value: byTransaction.get(id)!.activity, decimals })]),
  );

  // ponytail: only this page's dropped rows leave `total`; drops on other pages still count.
  return { total: ids.length - (page.length - transactions.length), transactions, activity };
};

/**
 * The transactions whose activity the fold credits to the line in the period,
 * newest first. A split shows on every line one of its parts lands on.
 */
export const getLineTransactions = async ({
  userId,
  planId,
  periodId,
  lineId,
  limit,
  offset,
  timezone,
}: {
  userId: number;
  planId: RecordId;
  periodId: RecordId;
  lineId: RecordId;
  limit: number;
  offset: number;
  timezone: string;
}): Promise<BudgetPlanLineTransactions<Transaction>> => {
  const plan = await findPlan({ planId, userId });

  const today = toZonedDateString({ date: new Date(), timezone });
  const periods = await ensurePeriods({ plan, today });
  const period = periods.find((entry) => entry.id === periodId);
  if (!period) throw new NotFoundError({ message: t({ key: 'budgetPlans.periodNotFound' }) });

  const decimals = await getCurrencyDecimals({ userId: plan.userId, code: plan.currencyCode });
  const [{ lines, ownerOf }, rows] = await Promise.all([
    loadLineOwnerResolver({ plan, start: toUtcDateString(period.startDate) }),
    getPlanPeriodTransactionActivity({ plan, period, until: periods.at(-1)!.endDate, decimals, timezone }),
  ]);
  if (!lines.some((line) => line.id === lineId)) {
    throw new NotFoundError({ message: t({ key: 'budgetPlans.lineNotFound' }) });
  }

  const { total, transactions } = await pageTransactionActivity({
    rows,
    includesCategory: (categoryId) => ownerOf(categoryId) === lineId,
    userId,
    decimals,
    limit,
    offset,
  });
  return { total, transactions };
};
