import { SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { getSubscriptions } from '@services/subscriptions';
import { z } from 'zod';

import { defineTool } from '../define-tool';

export const getRecurringPaymentsTool = defineTool({
  name: 'get_recurring_payments',
  toolset: 'subscriptions',
  access: 'read',
  description:
    'List all recurring payments of the user: subscriptions, bills (rent, utilities, taxes), installment plans and recurring income. Returns name, frequency (with intervalUnit and intervalCount for a custom one, anchorDay and secondAnchorDay for a semi_monthly one; anchorDay 31 otherwise means the last day of the month), weekendShift, expected amount, linked account/category, active state, and linked transaction count. Use isActive to filter active-only.',
  input: {
    isActive: z.boolean().optional().describe('Filter by active state. Omit to return all recurring payments'),
    type: z
      .enum([SUBSCRIPTION_TYPES.subscription, SUBSCRIPTION_TYPES.bill, SUBSCRIPTION_TYPES.installment])
      .optional()
      .describe('Filter by type: "subscription", "bill", or "installment"'),
  },
  run: async ({ userId, args }) => {
    const result = await getSubscriptions({ userId, isActive: args.isActive, type: args.type });

    // Drop userId, matchingRules (engine config blob), bare account/category FKs
    // (the embedded objects already carry them), audit timestamps and category UI hints.
    return result.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      expectedAmount: s.expectedAmount,
      expectedCurrencyCode: s.expectedCurrencyCode,
      frequency: s.frequency,
      intervalUnit: s.intervalUnit,
      intervalCount: s.intervalCount,
      anchorDay: s.anchorDay,
      secondAnchorDay: s.secondAnchorDay,
      weekendShift: s.weekendShift,
      startDate: s.startDate,
      endDate: s.endDate,
      isActive: s.isActive,
      notes: s.notes,
      linkedTransactionsCount: s.linkedTransactionsCount,
      account: s.account,
      category: s.category ? { id: s.category.id, name: s.category.name } : null,
    }));
  },
});
