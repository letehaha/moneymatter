import { CacheClient } from '@js/utils/cache';
import { runAfterCommit } from '@services/common/run-after-commit';
import { isTransactionActive } from '@services/common/with-transaction';

interface CachedEnvelope<T> {
  value: T | null;
}

export const extractUserIdFromBulkOptions = ({ options }: { options?: { where?: unknown } }): number | undefined => {
  const where = options?.where;
  if (where && typeof where === 'object' && 'userId' in where && typeof where.userId === 'number') {
    return where.userId;
  }
  return undefined;
};

/**
 * Transaction-aware Redis read-through cache keyed by `userId`.
 *
 * Wraps nullable payloads in `{ value }` to distinguish cached `null` from a miss, validates
 * cached entries before trusting them, bypasses Redis inside active CLS transactions to avoid
 * rollback poisoning and stale read-your-own-writes, and defers invalidations via `runAfterCommit`.
 */
export const createUserReadThroughCache = <T>({
  namespace,
  logPrefix,
  ttl,
  validate,
}: {
  namespace: string;
  logPrefix: string;
  ttl: number;
  /** Optional runtime guard for non-null cached values; returning false treats the entry as a miss. */
  validate?: ({ value }: { value: unknown }) => boolean;
}) => {
  const cache = new CacheClient<CachedEnvelope<T>>({ logPrefix, ttl });
  const keyFor = ({ userId }: { userId: number }): string => `${namespace}:${userId}`;

  const getOrLoad = async ({ userId, load }: { userId: number; load: () => Promise<T | null> }): Promise<T | null> => {
    const inTransaction = isTransactionActive();
    if (!inTransaction) {
      const cached = await cache.read(keyFor({ userId }));
      if (cached !== null && typeof cached === 'object' && 'value' in cached) {
        if (cached.value === null) return null;
        if (!validate || validate({ value: cached.value })) return cached.value as T;
      }
    }

    const value = await load();
    if (!inTransaction) {
      await cache.write({ key: keyFor({ userId }), value: { value } });
    }

    return value;
  };

  /** Drops one user's entry (or every entry when `userId` is omitted) after the root transaction commits. */
  const invalidate = ({ userId }: { userId?: number } = {}): Promise<void> =>
    runAfterCommit({
      fn: () => (userId !== undefined ? cache.delete(keyFor({ userId })) : cache.delete(`${namespace}:*`, true)),
    });

  const invalidateMany = ({ userIds }: { userIds: number[] }): Promise<void> => {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return Promise.resolve();
    return runAfterCommit({
      fn: () => cache.deleteBatch({ keys: unique.map((userId) => keyFor({ userId })) }),
    });
  };

  const invalidateForBulkOptions = ({ options }: { options?: { where?: unknown } } = {}): Promise<void> =>
    invalidate({ userId: extractUserIdFromBulkOptions({ options }) });

  return { getOrLoad, invalidate, invalidateMany, invalidateForBulkOptions };
};
