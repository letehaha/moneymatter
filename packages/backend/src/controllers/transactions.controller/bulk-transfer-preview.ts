import { createController } from '@controllers/helpers/controller-factory';
import { previewBulkTransfer } from '@services/transactions/bulk-transfer';
import { resolveBulkTargetIds } from '@services/transactions/matching-transactions';
import { z } from 'zod';

import {
  bulkTargetFields,
  bulkTargetIssue,
  bulkTransferSchema,
  hasOneBulkTarget,
  toBulkTarget,
} from './transaction-filters';

const schema = z.object({
  body: z.object({ ...bulkTargetFields, transfer: bulkTransferSchema }).refine(hasOneBulkTarget, bulkTargetIssue),
});

export default createController(schema, async ({ user, body }) => {
  const transactionIds = await resolveBulkTargetIds({ userId: user.id, ...toBulkTarget(body) });

  return { data: await previewBulkTransfer({ userId: user.id, transactionIds, transfer: body.transfer }) };
});
