import { TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { logger } from '@js/utils/logger';
import Transactions from '@models/transactions.model';

import { isDeadlockError } from '../../common/retry-on-deadlock';
import { runInSavepoint } from '../../common/run-in-savepoint';
import { findPlannedMatch } from './find-planned-match';
import { findManualMatch, mergeIntoManual } from './manual-match';
import { type IncomingTransactionData, mergeIntoPlanned } from './merge-into-planned';

export { accountHasPlannedRows, selectAccountsWithPlannedRows } from './find-planned-match';

/** Returns `null` when the merge failed, in which case the caller creates the row normally and nothing is lost. */
const mergeOrFallBack = async ({
  target,
  incoming,
  merge,
  kind,
}: {
  target: Transactions;
  incoming: IncomingTransactionData;
  merge: () => Promise<Transactions>;
  kind: 'planned' | 'manual';
}): Promise<Transactions | null> => {
  try {
    // The savepoint is what makes the fallback safe: the merge rewrites the row partway
    // through, and without a scoped rollback a later throw would leave that write in place while
    // the caller adds a second row for the same charge.
    const merged = await runInSavepoint(merge);

    logger.info(`Merged an incoming transaction into a ${kind} one`, {
      transactionId: merged.id,
      accountId: merged.accountId,
      originalId: incoming.originalId,
    });

    return merged;
  } catch (error) {
    // The savepoint rollback keeps the outer transaction's locks, so a deadlock would recur.
    if (isDeadlockError(error)) throw error;
    logger.error(
      {
        message: `Merge into a ${kind} transaction failed; creating the incoming transaction normally`,
        error: error as Error,
      },
      {
        accountId: target.accountId,
        originalId: incoming.originalId ?? null,
        targetTransactionId: target.id,
      },
    );
    return null;
  }
};

interface MatchParams {
  accountId: string;
  amount: Money;
  transactionType: TRANSACTION_TYPES;
  currencyCode: string;
  incoming: IncomingTransactionData;
}

/** Find the planned row an incoming bank/import transaction confirms and merge the bank's data into it. */
export const tryMergeIntoPlanned = async ({ incoming, ...params }: MatchParams): Promise<Transactions | null> => {
  const planned = await findPlannedMatch({ ...params, time: incoming.time });
  if (!planned) return null;

  return mergeOrFallBack({
    target: planned,
    incoming,
    kind: 'planned',
    merge: () => mergeIntoPlanned({ planned, incoming }),
  });
};

/** Find the hand-typed row an incoming bank row reports and merge the bank's data into it. */
export const tryMergeIntoManual = async ({
  incoming,
  accountOwnerUserId,
  ...params
}: MatchParams & { accountOwnerUserId: number }): Promise<Transactions | null> => {
  const row = await findManualMatch({ ...params, accountOwnerUserId, time: incoming.time });
  if (!row) return null;

  return mergeOrFallBack({ target: row, incoming, kind: 'manual', merge: () => mergeIntoManual({ row, incoming }) });
};
