import { FEATURES } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { setAssignment } from '@services/budget-plans/set-assignment';
import { setAssignmentBodyFields, setAssignmentBodySchema } from '@services/budget-plans/zod-schemas';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';

import { defineTool } from '../define-tool';

export const setBudgetPlanAssignmentTool = defineTool({
  name: 'set_budget_plan_assignment',
  toolset: 'budget-plans',
  access: 'write',
  feature: FEATURES.budget_plan,
  description:
    'Assign money to a budget plan line in a period, or change its carry policy or auto-cover setting there. Required: planId, periodId, lineId (from get_budget_plan_period) and scope (from_here: the amount becomes the baseline from this period on; this_period: the amount is a one-period override); send at least one of amount, carryPolicy and autoCover, since an empty change is refused. null clears amount or carryPolicy and an omitted field is left untouched. The period must be one the line is active in. Returns the updated period view, as get_budget_plan_period does. Needs a plan that includes budget plans.',
  input: {
    planId: recordId().describe('Budget plan ID (from list_budget_plans)'),
    periodId: recordId().describe('Period to assign in (from get_budget_plan_period)'),
    lineId: recordId().describe('Line to assign to (from get_budget_plan_period)'),
    scope: setAssignmentBodyFields.scope.describe(
      'from_here: the amount becomes the baseline from this period on and clears this period override. this_period: the amount is an override for this one period only. It only affects amount',
    ),
    amount: setAssignmentBodyFields.amount.describe(
      'Amount to assign in the plan currency, 0 or more, rounded half-up to the plan currency decimals. null clears it for the scope (the baseline for from_here, the override for this_period). Omit to leave it unchanged',
    ),
    carryPolicy: setAssignmentBodyFields.carryPolicy.describe(
      'How an unspent or overspent balance carries into the next period: floor, signed or none, for this line and period. null clears it back to the plan default. Omit to leave it unchanged',
    ),
    autoCover: setAssignmentBodyFields.autoCover.describe(
      'true: from this period on, when the line would end a period below zero, the missing amount is assigned to it automatically (autoAssigned in the period view) and comes out of Ready to Assign. false: stop from this period on; earlier periods keep their cover. Refused in a period that has ended: set it in the current period or a later one. Omit to leave it unchanged',
    ),
  },
  run: async ({ userId, args }) => {
    const { planId, periodId, lineId, ...body } = args;
    return setAssignment({
      userId,
      planId,
      periodId,
      lineId,
      ...setAssignmentBodySchema.parse(body),
      timezone: await getUserTimezone({ userId }),
    });
  },
});
