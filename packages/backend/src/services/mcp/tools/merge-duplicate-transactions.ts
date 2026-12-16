import { reconciliationMergeBodySchema } from '@controllers/transactions.controller/reconciliation-schemas';
import { mergeTransactions } from '@services/transactions/reconciliation/merge-transactions';

import { defineTool } from '../define-tool';

export const mergeDuplicateTransactionsTool = defineTool({
  name: 'merge_duplicate_transactions',
  toolset: 'review',
  access: 'write',
  description:
    'Merge duplicate transactions of one account into a survivor: the other rows are removed and their tracker, group and recurring payment links move to the survivor, which keeps its own data. The removed rows are soft-deleted, so restore_removed_transactions brings them back, but a restored row does not get its links back (they stay on the survivor). Planned rows, transfers, refund-linked rows, balance adjustments and rows on manual accounts are refused; hand-typed rows on a bank account are accepted, but when the merge holds a bank-synced row the survivor must be a bank-synced row. A merge whose rows link to different budgets, groups or recurring payments than the survivor can take is refused too. Returns { removedIds }, the merged rows.',
  input: {
    transactionIds: reconciliationMergeBodySchema.shape.transactionIds.describe(
      'IDs of the duplicate transactions, the survivor included (2 to 4, no repeats, all on the same account)',
    ),
    survivorId: reconciliationMergeBodySchema.shape.survivorId.describe(
      'ID of the transaction to keep; it must be one of transactionIds',
    ),
  },
  run: ({ userId, args }) =>
    mergeTransactions({
      userId,
      transactionIds: args.transactionIds,
      survivorId: args.survivorId,
    }),
});
