import { SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { getSubscriptionsSummary } from '@services/subscriptions';
import { z } from 'zod';

import { defineTool } from '../define-tool';

export const getRecurringPaymentsSummaryTool = defineTool({
  name: 'get_recurring_payments_summary',
  toolset: 'subscriptions',
  access: 'read',
  description:
    'Aggregate summary across all active recurring payments with an expected amount, split by direction. The cost totals mix every type: subscriptions, bills (rent, utilities, taxes) and installments, so do not present them as subscription spending; pass type="subscription" for subscriptions alone. Returns estimatedMonthlyCost and projectedYearlyCost of the expense ones, expectedMonthlyIncome of the income ones, activeCount as { expense, income }, averageMonthlyIncome over the last 6 complete months (observed from transaction history, separate from expectedMonthlyIncome), and percentOfIncome, the share of averageMonthlyIncome the estimatedMonthlyCost takes, or null when there is no income (all monetary values in the user base currency). Useful for "how much are my recurring payments per month?", "how much recurring income do I have?", or, with type="subscription", "how much do I spend on subscriptions?"',
  input: {
    type: z
      .enum([SUBSCRIPTION_TYPES.subscription, SUBSCRIPTION_TYPES.bill, SUBSCRIPTION_TYPES.installment])
      .optional()
      .describe('Limit the summary to a specific type: "subscription", "bill", or "installment"'),
  },
  run: ({ userId, args }) => getSubscriptionsSummary({ userId, type: args.type }),
});
