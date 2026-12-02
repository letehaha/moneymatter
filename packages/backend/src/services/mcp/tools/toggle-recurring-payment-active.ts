import { toggleSubscriptionActive } from '@services/subscriptions';
import { z } from 'zod';

import { defineTool } from '../define-tool';

export const toggleRecurringPaymentActiveTool = defineTool({
  name: 'toggle_recurring_payment_active',
  toolset: 'subscriptions',
  access: 'write',
  description:
    'Activate or deactivate a recurring payment. Inactive recurring payments are excluded from upcoming payment calculations and summary totals.',
  input: {
    id: z.string().describe('UUID of the recurring payment'),
    isActive: z.boolean().describe('True to activate the recurring payment, false to deactivate it'),
  },
  run: ({ userId, args }) => toggleSubscriptionActive({ id: args.id, userId, isActive: args.isActive }),
});
