import { recordId } from '@common/lib/zod/custom-types';
import { getPeriodView } from '@services/budget-plans/get-period-view';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';

import { defineTool } from '../define-tool';

export const getBudgetPlanPeriodTool = defineTool({
  name: 'get_budget_plan_period',
  toolset: 'budget-plans',
  access: 'read',
  description:
    'Read one period of a budget plan: the figures behind the Budget screen. Returns { period, header, groups, lines, pool, unbudgeted, goals, coverage }. header has totalAssigned, totalActivity (spending is negative), totalCarriedIn and totalAvailable. period.note is the note on the period, or null. Each line has what was assigned, autoAssigned (added on top of assigned to cover overspending while autoCover is true, counted in available and header.totalAssigned), its activity and what is available, its note for this period (or null), with its goal progress when it has a goal, and in the current period its pace (null otherwise or when nothing is funded): expectedPercent, the share of its carried-in plus assigned money usually spent by today, and the basis it comes from (history, schedule or even). pool (null without a pool) has readyToAssign, expectedRecurringIncome (null when actual-only), committedLater, the flow and the cash balance. unbudgeted lists the category activity no line covers, leaving out the ignoredCategoryIds of the plan (their spending still counts in the pool). coverage tells how ready the next period is. All amounts are decimals in the plan currency (list_budget_plans, currencyCode).',
  input: {
    planId: recordId().describe('Budget plan ID (from list_budget_plans)'),
    periodId: recordId().describe('Period ID (from list_budget_plan_periods)'),
  },
  run: async ({ userId, args }) =>
    getPeriodView({
      userId,
      planId: args.planId,
      periodId: args.periodId,
      timezone: await getUserTimezone({ userId }),
    }),
});
