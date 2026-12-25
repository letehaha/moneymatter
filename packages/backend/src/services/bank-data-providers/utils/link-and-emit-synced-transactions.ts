import { isTransactionActive } from '@services/common/with-transaction';
import { enqueueTransactionsForReview } from '@services/review/enqueue-transactions';

import { autoLinkTransfers } from './auto-link-transfers';
import { emitTransactionsSyncEvent } from './emit-transactions-sync-event';

export async function linkAndEmitSyncedTransactions({
  userId,
  accountId,
  transactionIds,
  extraAutoLinkCandidateIds,
}: {
  userId: number;
  accountId: string;
  transactionIds: string[];
  extraAutoLinkCandidateIds?: string[];
}): Promise<void> {
  let autoLinkedIds = new Set<string>();
  try {
    autoLinkedIds = await autoLinkTransfers({
      userId,
      transactionIds: [...transactionIds, ...(extraAutoLinkCandidateIds ?? [])],
    });
  } catch (error) {
    // Later syncs never pass committed rows again, so they are queued even when linking fails.
    // Inside an open transaction the failure aborted it, and the rows roll back with it.
    if (!isTransactionActive()) await enqueueTransactionsForReview({ userId, transactionIds });
    throw error;
  }
  await enqueueTransactionsForReview({ userId, transactionIds, autoLinkedIds });

  emitTransactionsSyncEvent({
    userId,
    accountId,
    transactionIds: transactionIds.filter((id) => !autoLinkedIds.has(id)),
  });
}
