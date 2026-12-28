import { sleep } from '@common/helpers';
import { logger } from '@js/utils/logger';
import { AsyncLocalStorage } from 'async_hooks';
import { DatabaseError } from 'sequelize';

import { isTransactionActive } from './with-transaction';

const PG_DEADLOCK_DETECTED = '40P01';

const firstAttempt = new AsyncLocalStorage<true>();

export const isDeadlockError = (error: unknown): boolean =>
  error instanceof DatabaseError && (error.parent as { code?: string } | undefined)?.code === PG_DEADLOCK_DETECTED;

/**
 * True in work started by the first attempt of a `retryOnDeadlock` call. A deadlock that
 * propagates out of that attempt is run again, so it is not a final failure yet.
 */
export const isDeadlockRetryPending = (): boolean => firstAttempt.getStore() === true;

/**
 * Run `fn` again once when Postgres picks it as a deadlock victim. The victim's transaction
 * is rolled back and its locks released, so the retry runs after the winner commits. Inside
 * an outer transaction there is nothing to retry: that transaction is aborted.
 */
export async function retryOnDeadlock<T>({ fn }: { fn: () => Promise<T> }): Promise<T> {
  if (isTransactionActive()) return fn();

  try {
    return await firstAttempt.run(true, fn);
  } catch (error) {
    if (!isDeadlockError(error)) throw error;
    const { parent, sql } = error as DatabaseError;
    logger.info('Deadlock detected, retrying once', { detail: (parent as { detail?: string }).detail, sql });
    await sleep({ ms: 500 + Math.random() * 1500 });
    return fn();
  }
}
