import { recordId } from '@common/lib/zod/custom-types';
import { getScheduled } from '@services/budget-plans/get-scheduled';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';

import { defineTool } from '../define-tool';

export const getBudgetPlanScheduledTool = defineTool({
  name: 'get_budget_plan_scheduled',
  toolset: 'budget-plans',
  access: 'read',
  description:
    'List what is still scheduled in a period of a budget plan, from today on: recurring payments and planned transactions dated in the period. Returns { items, outflows, inflows, nextDate }. Each item has source ("subscription" for a recurring payment, or "planned"), id, name, date, amount (signed, in the plan currency: outflows are negative), currencyCode and nativeAmount (in that currency), categoryId, lineId (the plan line that covers it, or null) and accountId. outflows and inflows hold the signed total and the count. A planned transaction excluded from stats is left out, along with the occurrence of the recurring payment it is linked to. A past period returns no items.',
  input: {
    planId: recordId().describe('Budget plan ID (from list_budget_plans)'),
    periodId: recordId().describe('Period ID (from list_budget_plan_periods)'),
  },
  run: async ({ userId, args }) =>
    getScheduled({ userId, planId: args.planId, periodId: args.periodId, timezone: await getUserTimezone({ userId }) }),
});
