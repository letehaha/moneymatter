import { API_ERROR_CODES, type RecordId } from '@bt/shared/types';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import { logger } from '@js/utils';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { runOutsideTransaction } from '@models/connection';
import { withTransaction } from '@root/services/common/with-transaction';
import { withLock } from '@services/common/lock';
import { retryOnDeadlock } from '@services/common/retry-on-deadlock';

import { AccountUnlinkedDuringSyncError } from '../base-provider';
import { bankProviderRegistry } from '../registry';
import { SyncStatus, getAccountSyncStatus, isActiveSync, setAccountSyncStatus } from '../sync/sync-status-tracker';

// Must outlive the 20 minute stale-sync threshold, or the lock expires while the account still reports SYNCING.
const SYNC_LOCK_TTL_SECONDS = 60 * 30;

/**
 * Throws LockedError when another sync holds any of the accounts.
 * Provider dedup is read-then-insert, so overlapping syncs import every row twice.
 */
export function withAccountSyncLock<R>({
  accountIds,
  fn,
}: {
  accountIds: [string, ...string[]];
  fn: () => Promise<R>;
}): Promise<R> {
  const locked = accountIds.reduce<() => Promise<R>>(
    (next, accountId) => withLock(`bank-sync:account:${accountId}`, next, { ttl: SYNC_LOCK_TTL_SECONDS }),
    fn,
  );

  return locked();
}

const runAccountSync = withTransaction(
  async ({ connectionId, userId, accountId }: { connectionId: string; userId: number; accountId: string }) => {
    // Re-loads connection + account by id to re-check ownership on every call,
    // keeping this safe as a standalone entry point. The resulting N+1 in the
    // auto-sync fan-out is by design (background work, runs after the response).
    const connection = await BankDataProviderConnections.findOne({
      where: {
        id: connectionId,
        userId: userId,
      },
    });

    if (!connection) {
      throw new NotFoundError({
        message: t({ key: 'errors.connectionNotFound' }),
        code: API_ERROR_CODES.notFound,
      });
    }

    const account = await Accounts.findOne({ where: { id: accountId, userId } });

    if (!account) {
      throw new NotFoundError({
        message: t({ key: 'bankDataProviders.accountNotLinkedToConnection' }),
        code: API_ERROR_CODES.notFound,
      });
    }

    if (account.bankDataProviderConnectionId !== connectionId) {
      // An unlink after the job was queued is a benign race. Its QUEUED status is settled here,
      // or a base-currency change drain waits on it.
      if (account.bankDataProviderConnectionId === null) {
        await runOutsideTransaction(() =>
          setAccountSyncStatus({ accountId: accountId as RecordId, status: SyncStatus.COMPLETED, userId }),
        ).catch((statusError: Error) => {
          logger.warn('[Bank Sync] Failed to mark the unlinked account COMPLETED', {
            accountId,
            connectionId,
            error: statusError.message,
          });
        });
      }
      throw new AccountUnlinkedDuringSyncError({
        message: t({ key: 'bankDataProviders.accountNotLinkedToConnection' }),
        code: API_ERROR_CODES.notFound,
      });
    }

    const provider = bankProviderRegistry.get(connection.providerType);
    return provider.syncTransactions({ connectionId, systemAccountId: accountId, userId });
  },
);

const failIfStillSyncing = async ({
  accountId,
  userId,
  message,
}: {
  accountId: string;
  userId: number;
  message: string;
}) => {
  try {
    const stored = await getAccountSyncStatus(accountId as RecordId);
    if (stored && isActiveSync({ status: stored.status })) {
      await setAccountSyncStatus({
        accountId: accountId as RecordId,
        status: SyncStatus.FAILED,
        error: message,
        userId,
      });
    }
  } catch (statusError) {
    logger.warn('[Bank Sync] Failed to mark the account FAILED after its retry failed', {
      accountId,
      error: (statusError as Error).message,
    });
  }
};

// Two syncs of one user can deadlock on rows they both write (payees, transfer pairs).
// The retry stays inside the lock so another sync can't take the account in between.
export const syncTransactionsForAccount = (params: { connectionId: string; userId: number; accountId: string }) =>
  withAccountSyncLock({
    accountIds: [params.accountId],
    fn: async () => {
      let attempts = 0;
      try {
        return await retryOnDeadlock({
          fn: () => {
            attempts += 1;
            return runAccountSync(params);
          },
        });
      } catch (error) {
        // The deadlocked first attempt left the account SYNCING, and a retry that fails before the provider runs writes no status.
        if (attempts > 1) await failIfStillSyncing({ ...params, message: (error as Error).message });
        throw error;
      }
    },
  });
