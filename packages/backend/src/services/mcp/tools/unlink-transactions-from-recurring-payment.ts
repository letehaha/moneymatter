import { recordId } from '@common/lib/zod/custom-types';
import { unlinkTransactionsFromSubscription } from '@services/subscriptions';
import { z } from 'zod';

import { defineTool } from '../define-tool';

export const unlinkTransactionsFromRecurringPaymentTool = defineTool({
  name: 'unlink_transactions_from_recurring_payment',
  toolset: 'subscriptions',
  access: 'write',
  description:
    'Unlink transactions from a recurring payment without deleting them. The link record is marked as unlinked and excluded from recurring payment history.',
  input: {
    subscriptionId: z.string().describe('UUID of the recurring payment'),
    transactionIds: z.array(recordId()).describe('IDs of transactions to unlink from the recurring payment'),
  },
  run: ({ userId, args }) =>
    unlinkTransactionsFromSubscription({
      subscriptionId: args.subscriptionId,
      transactionIds: args.transactionIds,
      userId,
    }),
});
