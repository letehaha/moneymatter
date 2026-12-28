import { BudgetPlanCashForecast, BudgetPlanPeriodCashSummary, RecordId } from '@bt/shared/types';
import { minorUnitsToApiDecimal } from '@common/types/money';
import { toZonedDateString } from '@common/utils/date';

import { getPlanCash, type PlanCash } from './activity/get-plan-cash';
import { periodCutoffs } from './date-ranges';
import { findPlan } from './find-plan';
import type { FoldedPeriodView } from './fold/fold-plan';
import { foldPeriod, forecastPeriods, loadFoldInput } from './get-period-view';
import { getRecordedRecurringPayments } from './get-recorded-recurring-payments';
import {
  type PeriodTotals,
  emptyRecurringPaymentTotals,
  getRecurringPaymentTotals,
} from './get-recurring-payment-totals';
import { planAccountIds } from './get-scheduled';

/** Minor units in, minor units out. */
const projectCash = ({
  view,
  cash,
  recurring,
}: {
  view: FoldedPeriodView;
  cash: PlanCash['flow'];
  recurring: PeriodTotals;
}): BudgetPlanCashForecast => {
  let remainingSpending = recurring.upcoming.expense;
  for (const line of view.lines) {
    const unspentAssignment = Math.max(0, line.assigned + line.autoAssigned + Math.min(0, line.activity));
    // Scheduled bills already count in remainingSpending. Add only the assignment left over after those bills.
    remainingSpending += Math.max(0, unspentAssignment - (recurring.expensesByLine.get(line.lineId) ?? 0));
  }

  const { opening: openingBalance, closing, income, spending } = cash;
  return {
    openingBalance,
    income: income + recurring.upcoming.income,
    spending: spending + remainingSpending,
    otherMovements: closing - openingBalance - income + spending + recurring.excludedNet,
    closingBalance: closing + recurring.upcoming.income - remainingSpending + recurring.excludedNet,
  };
};

export const getPeriodCashSummary = async ({
  userId,
  planId,
  periodId,
  timezone,
}: {
  userId: number;
  planId: RecordId;
  periodId: RecordId;
  timezone: string;
}): Promise<BudgetPlanPeriodCashSummary> => {
  const plan = await findPlan({ planId, userId });

  const today = toZonedDateString({ date: new Date(), timezone });
  const [foldInput, accountIds] = await Promise.all([
    loadFoldInput({ plan, today, timezone }),
    planAccountIds({ plan }),
  ]);
  const { decimals } = foldInput;
  const { view } = foldPeriod({ foldInput, periodId });
  const { startDate: start, endDate: end, isCurrent } = view.period;
  const running = end > today;
  const { tomorrow, closing } = periodCutoffs({ today, end });
  const [recurringByPeriod, recorded, cash] = await Promise.all([
    getRecurringPaymentTotals({
      plan,
      accountIds,
      periods: running ? forecastPeriods({ foldInput, views: [view] }) : [],
      today,
      timezone,
      decimals,
    }),
    getRecordedRecurringPayments({ plan, start, end, tomorrow, timezone, decimals }),
    isCurrent
      ? getPlanCash({ plan, opening: start, closing, flowRange: { from: start, until: end }, decimals, timezone })
      : null,
  ]);

  const recurring = running ? recurringByPeriod.get(view.period.id)! : emptyRecurringPaymentTotals();
  const cashForecast = cash ? projectCash({ view, cash: cash.flow, recurring }) : null;
  const decimal = (value: number) => minorUnitsToApiDecimal({ value, decimals });
  return {
    upcoming: { income: decimal(recurring.upcoming.income), expense: decimal(recurring.upcoming.expense) },
    scheduledPayments: {
      received: decimal(recorded.received),
      paid: decimal(recorded.paid),
      incoming: decimal(recorded.incoming + recurring.scheduled.income),
      outgoing: decimal(recorded.outgoing + recurring.scheduled.expense),
    },
    cashForecast: cashForecast && {
      openingBalance: decimal(cashForecast.openingBalance),
      income: decimal(cashForecast.income),
      spending: decimal(cashForecast.spending),
      otherMovements: decimal(cashForecast.otherMovements),
      closingBalance: decimal(cashForecast.closingBalance),
    },
  };
};
