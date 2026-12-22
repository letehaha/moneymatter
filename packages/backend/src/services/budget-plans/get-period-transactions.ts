import {
  BudgetPlanPaymentRow,
  BudgetPlanPaymentScope,
  BudgetPlanPeriodTransactions,
  BudgetPlanTransactionScope,
  RecordId,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { Money, minorUnitsToApiDecimal } from '@common/types/money';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import BudgetPeriods from '@models/budget-periods.model';
import BudgetPlans from '@models/budget-plans.model';
import { getTransactionsByIds } from '@services/transactions/get-by-ids';

import { getPlanPeriodTransactionActivity } from './activity/get-plan-activity';
import { addUtcDays } from './date-ranges';
import { findPlan } from './find-plan';
import { foldPlan, toPlanPeriod, unbudgetedRootResolver } from './fold/fold-plan';
import { pageTransactionActivity } from './get-line-transactions';
import { loadFoldInput } from './get-period-view';
import { listRecordedRecurringPayments } from './get-recorded-recurring-payments';
import { getRecurringPaymentTotals } from './get-recurring-payment-totals';
import { planAccountIds } from './get-scheduled';
import { ensurePeriods } from './periods/ensure-periods';
import { loadLineOwnerResolver } from './validate-line-categories';

type Transaction = Awaited<ReturnType<typeof getTransactionsByIds>>[number];

const scheduledPaymentPage = async ({
  plan,
  period,
  scope,
  today,
  timezone,
  decimals,
  limit,
  offset,
}: {
  plan: BudgetPlans;
  period: BudgetPeriods;
  scope: BudgetPlanPaymentScope;
  today: string;
  timezone: string;
  decimals: number;
  limit: number;
  offset: number;
}) => {
  const viewPeriod = toPlanPeriod({ period, today });
  const { startDate: start, endDate: end } = viewPeriod;
  const upcoming = scope === 'incoming' || scope === 'outgoing';
  const [recorded, recurring] = await Promise.all([
    listRecordedRecurringPayments({
      plan,
      start,
      end,
      tomorrow: addUtcDays({ date: today, days: 1 }),
      timezone,
      scope,
    }),
    upcoming && end > today
      ? Promise.all([loadLineOwnerResolver({ plan, start }), planAccountIds({ plan })]).then(
          ([{ ownerOf: lineOf }, accountIds]) =>
            getRecurringPaymentTotals({
              plan,
              accountIds,
              periods: [{ period: viewPeriod, lineOf }],
              today,
              timezone,
              decimals,
              includeScheduledItems: true,
            }),
        )
      : null,
  ]);

  const type = scope === 'incoming' ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense;
  const expense = scope === 'paid' || scope === 'outgoing';
  const signedAmount = (amount: number) => minorUnitsToApiDecimal({ value: expense ? -amount : amount, decimals });
  const rows = [
    ...recorded.map(({ id, date, amount }) => ({
      id,
      date,
      transactionId: id,
      amount: Money.fromDecimal(amount).toMinorUnits({ decimals }),
      estimate: null,
    })),
    ...(recurring?.get(period.id)?.scheduledItems.filter((item) => item.type === type) ?? []).map(
      ({ subscriptionId, name, date, amount, transactionId }) => ({
        id: transactionId ?? subscriptionId,
        date,
        transactionId,
        amount,
        estimate: transactionId ? null : { subscriptionId, name, date, amount: signedAmount(amount) },
      }),
    ),
  ];
  rows.sort(
    (a, b) => (upcoming ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) || a.id.localeCompare(b.id),
  );
  const page = rows.slice(offset, offset + limit);
  const ids = page.flatMap(({ transactionId }) => transactionId ?? []);
  const fetched = new Map((await getTransactionsByIds({ userId: plan.userId, ids })).map((tx) => [tx.id, tx]));
  const transactions: Transaction[] = [];
  const paymentRows: BudgetPlanPaymentRow[] = [];
  const activity: Record<string, number> = {};
  for (const { transactionId, amount, estimate } of page) {
    if (estimate) {
      paymentRows.push({ estimate });
    } else if (transactionId) {
      const tx = fetched.get(transactionId);
      if (!tx) continue;
      transactions.push(tx);
      paymentRows.push({ transactionId });
      if (tx.currencyCode !== plan.currencyCode) activity[transactionId] = signedAmount(amount);
    }
  }
  return {
    total: rows.length - (ids.length - transactions.length),
    transactions,
    activity,
    paymentRows,
  };
};

export const getPeriodTransactions = async ({
  userId,
  planId,
  periodId,
  scope,
  categoryId: rootCategoryId,
  limit,
  offset,
  timezone,
}: {
  userId: number;
  planId: RecordId;
  periodId: RecordId;
  scope: BudgetPlanTransactionScope;
  /** `unbudgeted` only: the root category to list. */
  categoryId?: RecordId;
  limit: number;
  offset: number;
  timezone: string;
}): Promise<BudgetPlanPeriodTransactions<Transaction>> => {
  const plan = await findPlan({ planId, userId });
  const today = toZonedDateString({ date: new Date(), timezone });
  const foldInput = scope === 'overspent' ? await loadFoldInput({ plan, today, timezone }) : null;
  const periods = foldInput?.periods ?? (await ensurePeriods({ plan, today }));
  const index = periods.findIndex((period) => period.id === periodId);
  const period = periods[index];
  if (!period) throw new NotFoundError({ message: t({ key: 'budgetPlans.periodNotFound' }) });

  const decimals = foldInput?.decimals ?? (await getCurrencyDecimals({ userId, code: plan.currencyCode }));
  if (scope !== 'spent' && scope !== 'overspent' && scope !== 'unbudgeted') {
    return scheduledPaymentPage({ plan, period, scope, today, timezone, decimals, limit, offset });
  }

  const view = foldInput ? foldPlan(foldInput)[index] : undefined;
  const overspent = view
    ? new Set(view.lines.filter(({ available }) => available < 0).map(({ lineId }) => lineId))
    : null;
  if (overspent?.size === 0) return { total: 0, transactions: [], activity: {} };

  const [{ ownerOf, categories, byId }, rows] = await Promise.all([
    loadLineOwnerResolver({ plan, start: toUtcDateString(period.startDate) }),
    getPlanPeriodTransactionActivity({ plan, period, until: periods.at(-1)!.endDate, decimals, timezone }),
  ]);

  let includesCategory = (categoryId: string | null) => {
    const lineId = ownerOf(categoryId);
    return lineId !== null && (overspent === null || overspent.has(lineId));
  };
  if (scope === 'unbudgeted') {
    if (!rootCategoryId || !byId.has(rootCategoryId)) {
      throw new NotFoundError({ message: t({ key: 'budgetPlans.categoryNotFound' }) });
    }
    const totals = new Map<string | null, number>();
    for (const row of rows) totals.set(row.categoryId, (totals.get(row.categoryId) ?? 0) + row.activity);
    const rootOf = unbudgetedRootResolver({ ignoredCategoryIds: plan.ignoredCategoryIds, categories, byId });
    includesCategory = (categoryId) =>
      ownerOf(categoryId) === null && rootOf({ categoryId, activity: totals.get(categoryId)! }) === rootCategoryId;
  }

  return pageTransactionActivity({
    rows,
    includesCategory,
    userId,
    decimals,
    limit,
    offset,
  });
};
