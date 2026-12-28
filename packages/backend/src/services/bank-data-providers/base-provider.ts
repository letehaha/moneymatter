import { API_ERROR_CODES, DEACTIVATION_REASON, type RecordId } from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '@js/errors';
import { logger } from '@js/utils';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { connection as dbConnection, runOutsideTransaction } from '@models/connection';
import { runPendingLinkAbsorb } from '@services/accounts/absorb-link-residual';
import { lockLinkedBankAccount } from '@services/accounts/lock-account-row';
import { stampBankHistorySeam } from '@services/accounts/rebuild-balance-history';
import { isDeadlockError, isDeadlockRetryPending } from '@services/common/retry-on-deadlock';
import { withTransaction } from '@services/common/with-transaction';
import { isBaseCurrencyChangeLocked } from '@services/currencies/base-currency-lock';

import { SyncStatus, setAccountSyncStatus } from './sync/sync-status-tracker';
import { AuthTrackingMetadata, LoadTransactionsForPeriodResult, ProviderAccount, ProviderMetadata } from './types';
import { linkAndEmitSyncedTransactions } from './utils/link-and-emit-synced-transactions';

/**
 * After this many consecutive auth failures the connection is auto-deactivated
 * to stop us hammering the upstream with bad credentials.
 */
const AUTH_FAILURE_DEACTIVATION_THRESHOLD = 2;

/**
 * Thrown from a provider's per-row persist loop to unwind an inline sync when a
 * base-currency recalculation acquires the user's lock mid-run. runSyncWithStatus
 * catches it and marks the account FAILED — a terminal state, so the recalc's
 * drain (which waits while any of the user's accounts are QUEUED/SYNCING) stops
 * waiting. The next auto-sync re-fetches the skipped, deduped rows.
 */
class BaseCurrencyChangeLockedError extends Error {
  constructor() {
    super(t({ key: 'currencies.baseCurrencyChangeInProgress' }));
    this.name = 'BaseCurrencyChangeLockedError';
  }
}

/** An unlink committed while the sync fetched: its rows roll back and the account counts as synced. */
export class AccountUnlinkedDuringSyncError extends NotFoundError {}

/**
 * Abstract base class for all bank data providers.
 * Provides common functionality and enforces implementation of required methods.
 *
 * All providers (Monobank, Enable Banking, etc.) should extend this class.
 */
export abstract class BaseBankDataProvider {
  // ============================================================================
  // Abstract Properties - Must be implemented by child classes
  // ============================================================================

  /**
   * Provider metadata (name, features, credential fields, etc.)
   * Must be defined by each provider implementation
   */
  abstract readonly metadata: ProviderMetadata;

  // ============================================================================
  // Helper Methods - Available to all providers
  // ============================================================================

  /**
   * Get a connection from database by ID
   * @param connectionId - Connection ID to fetch
   * @returns Connection model instance
   * @throws NotFoundError if connection not found
   */
  protected async getConnection(connectionId: string): Promise<BankDataProviderConnections> {
    return findOrThrowNotFound({
      query: BankDataProviderConnections.findByPk(connectionId),
      message: t({ key: 'errors.connectionIdNotFound', variables: { connectionId } }),
    });
  }

  /**
   * Update last sync timestamp for a connection
   * @param connectionId - Connection ID to update
   */
  protected async updateLastSync(connectionId: string): Promise<void> {
    await BankDataProviderConnections.update({ lastSyncAt: new Date() }, { where: { id: connectionId } });
  }

  /**
   * Get a system account by ID
   * @param systemAccountId - Account ID to fetch
   * @returns Account model instance
   * @throws NotFoundError if account not found
   */
  protected async getSystemAccount(systemAccountId: string): Promise<Accounts> {
    return findOrThrowNotFound({
      query: Accounts.findByPk(systemAccountId),
      message: t({ key: 'errors.accountIdNotFound', variables: { accountId: systemAccountId } }),
    });
  }

  /** `label` for the first connection of this provider, `label (n)` for the n-th. */
  protected async nextConnectionName({ userId, label }: { userId: number; label: string }): Promise<string> {
    const existingConnections = await BankDataProviderConnections.count({
      where: { userId, providerType: this.metadata.type },
    });
    return existingConnections > 0 ? `${label} (${existingConnections + 1})` : label;
  }

  /**
   * Get decrypted credentials for a connection
   * @param connectionId - Connection ID
   * @returns Decrypted credentials object
   */
  protected async getDecryptedCredentials(connectionId: string): Promise<Record<string, unknown>> {
    const connection = await this.getConnection(connectionId);
    return connection.getDecryptedCredentials();
  }

  // ============================================================================
  // Auth Failure Tracking
  // ============================================================================

  /**
   * Whether a thrown error represents an auth failure for this provider.
   * Default treats any `ForbiddenError` as an auth failure. Providers whose
   * upstream returns auth failures via different mechanisms (e.g. HTTP 401/403
   * wrapped in a custom error class) should override this.
   */
  protected isAuthError(error: unknown): boolean {
    return error instanceof ForbiddenError;
  }

  /**
   * Run an authenticated upstream request with auth-failure tracking: reset the
   * failure counter on success, count (and possibly deactivate) on an auth error,
   * and rethrow any error.
   */
  protected async withAuthTracking<T>({
    connectionId,
    request,
  }: {
    connectionId: string;
    request: () => Promise<T>;
  }): Promise<T> {
    try {
      const result = await request();
      await this.resetAuthFailures(connectionId);
      return result;
    } catch (error) {
      await this.handleAuthError({ connectionId, error });
      throw error;
    }
  }

  /**
   * Clear auth-failure state and reactivate after a credential refresh. Does not
   * save: the caller's single save() must persist credentials and this state together.
   */
  protected reactivateConnection({ connection }: { connection: BankDataProviderConnections }): void {
    // Always a new object: Sequelize only flags a JSONB column changed when its reference changes.
    connection.metadata = {
      ...(connection.metadata as AuthTrackingMetadata | null),
      consecutiveAuthFailures: 0,
      deactivationReason: null,
    } satisfies AuthTrackingMetadata;
    connection.isActive = true;
  }

  /**
   * Increment the connection's consecutive auth-failure counter and deactivate
   * the connection once the threshold is reached. No-ops for non-auth errors.
   */
  private async handleAuthError({ connectionId, error }: { connectionId: string; error: unknown }): Promise<void> {
    if (!this.isAuthError(error)) return;

    try {
      const [rows] = await dbConnection.sequelize.query(
        `UPDATE "BankDataProviderConnections"
            SET "metadata" = jsonb_set(
                  jsonb_set(COALESCE("metadata", '{}'::jsonb), '{consecutiveAuthFailures}',
                    to_jsonb(COALESCE(("metadata"->>'consecutiveAuthFailures')::integer, 0) + 1), true),
                  '{deactivationReason}',
                  CASE WHEN COALESCE(("metadata"->>'consecutiveAuthFailures')::integer, 0) + 1 >= :threshold
                    THEN to_jsonb(CAST(:reason AS text))
                    ELSE COALESCE("metadata"->'deactivationReason', 'null'::jsonb) END, true),
                "isActive" = CASE
                  WHEN COALESCE(("metadata"->>'consecutiveAuthFailures')::integer, 0) + 1 >= :threshold
                    THEN false ELSE "isActive" END,
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = :connectionId
          RETURNING ("metadata"->>'consecutiveAuthFailures')::integer AS failures`,
        {
          replacements: {
            connectionId,
            threshold: AUTH_FAILURE_DEACTIVATION_THRESHOLD,
            reason: DEACTIVATION_REASON.AUTH_FAILURE,
          },
          transaction: null,
        },
      );
      const failures = (rows as Array<{ failures: number }>)[0]?.failures;
      if (failures && failures >= AUTH_FAILURE_DEACTIVATION_THRESHOLD) {
        logger.info(
          `[${this.metadata.name}] Connection ${connectionId} deactivated after ${failures} consecutive auth failures`,
        );
      }
    } catch (metaError) {
      logger.error({
        message: `[${this.metadata.name}] Failed to update auth failure metadata:`,
        error: metaError as Error,
      });
    }
  }

  /**
   * Reset the consecutive auth-failure counter after a successful call.
   * Failures here are swallowed because the recorded count is non-critical:
   * we'd rather risk an extra deactivation than fail a working request.
   */
  private async resetAuthFailures(connectionId: string): Promise<void> {
    try {
      await dbConnection.sequelize.query(
        `UPDATE "BankDataProviderConnections"
            SET "metadata" = jsonb_set(COALESCE("metadata", '{}'::jsonb), '{consecutiveAuthFailures}', '0'::jsonb, true),
                "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = :connectionId
            AND COALESCE(("metadata"->>'consecutiveAuthFailures')::integer, 0) <> 0`,
        { replacements: { connectionId }, transaction: null },
      );
    } catch (error) {
      logger.warn(`[${this.metadata.name}] Failed to reset auth failure count`, {
        connectionId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Validate that a connection belongs to the correct provider type
   * @param connection - Connection to validate
   * @throws Error if provider type mismatch
   */
  protected validateProviderType(connection: BankDataProviderConnections): void {
    if (connection.providerType !== this.metadata.type) {
      throw new Error(
        t({
          key: 'errors.providerTypeMismatch',
          variables: {
            connectionId: connection.id,
            actualType: connection.providerType,
            expectedType: this.metadata.type,
          },
        }),
      );
    }
  }

  // ============================================================================
  // Sync Lifecycle Scaffolding
  // ============================================================================

  /**
   * Abort an inline sync mid-run if a base-currency recalculation holds the
   * user's lock. Called at row-batch boundaries inside the per-row persist loops
   * (every ~25 createTransaction calls) so a sync that started just before the
   * lock landed stops committing old-base rows past the recalc's snapshot.
   * Throws {@link BaseCurrencyChangeLockedError}, which runSyncWithStatus turns
   * into a terminal FAILED status.
   */
  protected async abortSyncIfBaseCurrencyChangeLocked({ userId }: { userId: number }): Promise<void> {
    if (await isBaseCurrencyChangeLocked({ userId })) {
      throw new BaseCurrencyChangeLockedError();
    }
  }

  /**
   * Returns a checkpoint to call once per row inside a persist loop. It bails out
   * the moment a base-currency change takes the lock, so rows stop landing against
   * the old base past the recalc's snapshot. The lock is only read every 25 rows to
   * bound the Redis GET; the returned closure owns that counter.
   */
  protected createBaseCurrencyLockCheckpoint({ userId }: { userId: number }): () => Promise<void> {
    let processedInLoop = 0;
    return async () => {
      if (processedInLoop % 25 === 0) {
        await this.abortSyncIfBaseCurrencyChangeLocked({ userId });
      }
      processedInLoop += 1;
    };
  }

  /**
   * Wrap a provider's inline sync work with the shared status lifecycle:
   * SYNCING → work → updateLastSync → auto-link transfers → emit event →
   * COMPLETED. On error, log via `errorLogMessage`, record FAILED with the error
   * message, then rethrow. A deadlock the caller's `retryOnDeadlock` is about to
   * retry is rethrown with the status left at SYNCING.
   *
   * `work` must return an object containing `transactionIds` — the ids created
   * during persistence — so the emit event can carry them. `extraAutoLinkCandidateIds`
   * widens the auto-link scope with already-stored rows the sync made linkable (a pending
   * row upgraded to booked) without emitting them. Any extra fields on the result are
   * passed through to the caller untouched.
   *
   * Providers whose upstream uses a job queue (Monobank) should use
   * {@link runQueuedSync} instead — the worker, not this helper, owns the
   * SYNCING → COMPLETED transition there.
   */
  protected async runSyncWithStatus<T extends { transactionIds: string[]; extraAutoLinkCandidateIds?: string[] }>({
    systemAccountId,
    userId,
    connectionId,
    errorLogMessage,
    work,
  }: {
    systemAccountId: RecordId;
    userId: number;
    connectionId: string;
    errorLogMessage: string;
    work: () => Promise<T>;
  }): Promise<T> {
    await setAccountSyncStatus({ accountId: systemAccountId, status: SyncStatus.SYNCING, userId });

    try {
      // The link is re-checked under the row lock only after every fetch: an unlink that
      // committed meanwhile rolls back all rows this sync wrote.
      const result = await withTransaction(async () => {
        const synced = await work();
        if (!(await lockLinkedBankAccount({ accountId: systemAccountId, connectionId }))) {
          throw new AccountUnlinkedDuringSyncError({
            message: t({ key: 'bankDataProviders.accountNotLinkedToConnection' }),
            code: API_ERROR_CODES.notFound,
          });
        }
        await this.updateLastSync(connectionId);
        return synced;
      })();

      await linkAndEmitSyncedTransactions({
        userId,
        accountId: systemAccountId,
        transactionIds: result.transactionIds,
        extraAutoLinkCandidateIds: result.extraAutoLinkCandidateIds,
      });

      await runPendingLinkAbsorb({ accountId: systemAccountId, userId });
      await stampBankHistorySeam({ accountId: systemAccountId });

      await setAccountSyncStatus({ accountId: systemAccountId, status: SyncStatus.COMPLETED, userId });

      return result;
    } catch (error) {
      if (error instanceof AccountUnlinkedDuringSyncError) {
        logger.info('[Bank Sync] Account unlinked during sync, its rows rolled back', {
          accountId: systemAccountId,
          connectionId,
        });
        // Outside the ambient transaction: it rolls back, so a COMPLETED deferred to its commit never lands.
        try {
          await runOutsideTransaction(() =>
            setAccountSyncStatus({ accountId: systemAccountId, status: SyncStatus.COMPLETED, userId }),
          );
        } catch (statusError) {
          logger.warn('[Bank Sync] Failed to mark the unlinked account COMPLETED', {
            accountId: systemAccountId,
            connectionId,
            error: statusError instanceof Error ? statusError.message : String(statusError),
          });
        }
        throw error;
      }
      if (error instanceof ServiceUnavailableError) {
        // An unreachable bank provider is an expected outage, so it stays out of Sentry.
        logger.info('[Bank Sync] Bank provider unavailable, sync skipped', {
          accountId: systemAccountId,
          connectionId,
          reason: error.message,
        });
      } else if (isDeadlockError(error) && isDeadlockRetryPending()) {
        // The caller runs this sync again, so the account stays SYNCING: FAILED here reaches the UI as a final failure.
        logger.info('[Bank Sync] Sync deadlocked with a concurrent sync, retrying', {
          accountId: systemAccountId,
          connectionId,
        });
        throw error;
      } else {
        logger.error({ message: errorLogMessage, error: error as Error });
      }
      const message = error instanceof Error ? error.message : 'Unknown error';
      await setAccountSyncStatus({
        accountId: systemAccountId,
        status: SyncStatus.FAILED,
        error: message,
        userId,
      });
      throw error;
    }
  }

  /**
   * Variant of {@link runSyncWithStatus} for providers whose sync hands work
   * off to a job queue (Monobank → BullMQ). Marks the account QUEUED, runs the
   * `enqueue` callback (which returns the queue's job descriptor), and returns
   * it. On error, records FAILED with the error message and rethrows.
   *
   * Critically, this helper NEVER touches SYNCING or COMPLETED — those are the
   * worker's responsibility. Calling it on an inline-sync provider would leave
   * the account stuck in QUEUED.
   */
  protected async runQueuedSync<T>({
    systemAccountId,
    userId,
    enqueue,
  }: {
    systemAccountId: RecordId;
    userId: number;
    enqueue: () => Promise<T>;
  }): Promise<T> {
    await setAccountSyncStatus({ accountId: systemAccountId, status: SyncStatus.QUEUED, userId });

    try {
      return await enqueue();
    } catch (error) {
      // Just in case, catch any errors that happened before and during queueing
      // Everything that happens inside workers is handled by workers
      const message = error instanceof Error ? error.message : 'Unknown error';
      await setAccountSyncStatus({
        accountId: systemAccountId,
        status: SyncStatus.FAILED,
        error: message,
        userId,
      });
      throw error;
    }
  }

  // ============================================================================
  // Provider contract
  // ============================================================================

  /**
   * Create a new connection to this provider for a user
   * @param userId - User creating the connection
   * @param credentials - Provider-specific credentials
   * @returns Connection ID
   */
  abstract connect(userId: number, credentials: unknown): Promise<string>;

  /**
   * Disconnect and remove a provider connection. A provider whose upstream holds
   * a revocable session or consent must override this to revoke it.
   * @param connectionId - Connection to disconnect
   */
  async disconnect(connectionId: string): Promise<void> {
    const connection = await this.getConnection(connectionId);
    this.validateProviderType(connection);
    await connection.destroy();
  }

  /**
   * Validate credentials by testing connection to provider
   * @param credentials - Credentials to validate
   * @returns True if credentials are valid
   */
  abstract validateCredentials(credentials: unknown): Promise<boolean>;

  /**
   * Update credentials for an existing connection
   * @param connectionId - Connection to update
   * @param newCredentials - New credentials to store
   */
  abstract refreshCredentials(connectionId: string, newCredentials: unknown): Promise<void>;

  /**
   * Fetch list of accounts from provider (without saving to DB)
   * @param connectionId - Connection to fetch accounts from
   * @returns List of provider accounts
   */
  abstract fetchAccounts(connectionId: string): Promise<ProviderAccount[]>;

  /**
   * Sync transactions for a specific account to our database
   * @param connectionId - Connection ID
   * @param systemAccountId - Our internal account ID
   * @param userId - User ID for SSE notifications
   * @returns Either void (immediate sync) or job info (queue-based sync)
   */
  abstract syncTransactions({
    connectionId,
    systemAccountId,
    userId,
  }: {
    connectionId: string;
    systemAccountId: string;
    userId: number;
  }): Promise<void | { jobGroupId: string; totalBatches: number; estimatedMinutes: number }>;

  /**
   * Load transactions for an explicit historical window (the account-details
   * "load data for period" picker). Optional — only providers that support
   * date-range historical loads implement it.
   */
  loadTransactionsForPeriod?(args: {
    connectionId: string;
    systemAccountId: string;
    userId: number;
    from: Date;
    to: Date;
    /** "All available": `from` is only a floor, so the provider may stop once the account's history ends. */
    allHistory?: boolean;
  }): Promise<LoadTransactionsForPeriodResult>;

  /**
   * Sync several accounts of one connection in a single batched pass (optional).
   * Implemented only by providers whose upstream returns every account (with
   * transactions) in one response — e.g. SimpleFIN's `/accounts` — so the
   * orchestrators can fetch once per window instead of once per account,
   * respecting tight request budgets. Providers without it fall back to the
   * per-account `syncTransactions`. Marks each account's sync status internally.
   */
  syncConnectionAccounts?(args: { connectionId: string; userId: number; systemAccountIds: string[] }): Promise<void>;
}
