import { recordId } from '@common/lib/zod/custom-types';
import { getPeriodCashSummary } from '@services/budget-plans/get-period-cash-summary';
import { getPeriodView } from '@services/budget-plans/get-period-view';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';

import { defineTool } from '../define-tool';

export const getBudgetPlanPeriodTool = defineTool({
  name: 'get_budget_plan_period',
  toolset: 'budget-plans',
  access: 'read',
  description:
    'Read one period of a budget plan: the figures behind the Budget screen. Returns { period, header, upcoming, scheduledPayments, cashForecast, groups, lines, pool, unbudgeted, goals, coverage }. header has totalAssigned, totalActivity (spending is negative), totalCarriedIn and totalAvailable. period.note is the note on the period, or null. upcoming has the income and expense of recurring payments still expected in the period and not yet paid, including bills overdue from earlier periods when it is the current one, as positive amounts. scheduledPayments has received and paid (recurring payments booked before tomorrow) and incoming and outgoing (recurring payments booked from tomorrow on plus estimates for scheduled occurrences due from today), as positive amounts. cashForecast is the projected cash of the plan accounts for the current period (openingBalance, income, spending, otherMovements, closingBalance), null for any other period. Transactions excluded from stats are left out of upcoming, scheduledPayments and the cashForecast income and spending; otherMovements holds them, along with balance adjustments. Each line has what was assigned, autoAssigned (added on top of assigned to cover overspending while autoCover is true, counted in available and header.totalAssigned), its activity and what is available, its note for this period (or null), with its goal progress when it has a goal, and in the current period its pace (null otherwise or when nothing is funded): expectedPercent, the share of its carried-in plus assigned money usually spent by today, and the basis it comes from (history, schedule or even). pool (null without a pool) has readyToAssign, expectedRecurringIncome (the recurring income not on a line still expected this period, counted in readyToAssign; null when the plan forecasts actual income only), committedLater, the flow and the cash balance; balance.expectedRecurringIncome is that expected income summed through this period, present only when the forecast is on. unbudgeted lists the category activity no line covers, leaving out the ignoredCategoryIds of the plan (their spending still counts in the pool). coverage tells how ready the next period is. All amounts are decimals in the plan currency (list_budget_plans, currencyCode).',
  input: {
    planId: recordId().describe('Budget plan ID (from list_budget_plans)'),
    periodId: recordId().describe('Period ID (from list_budget_plan_periods)'),
  },
  run: async ({ userId, args }) => {
    const params = {
      userId,
      planId: args.planId,
      periodId: args.periodId,
      timezone: await getUserTimezone({ userId }),
    };
    const [view, cashSummary] = await Promise.all([getPeriodView(params), getPeriodCashSummary(params)]);
    return { ...view, ...cashSummary };
  },
});
