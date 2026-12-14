import { logger } from '@js/utils/logger';
import UserActiveDays from '@models/user-active-days.model';
import { redisClient } from '@root/redis-client';

const DEDUPE_TTL_SECONDS = 25 * 60 * 60;

const writeActiveDay = async ({ userId }: { userId: number }) => {
  const date = new Date().toISOString().slice(0, 10);
  const key = `active-day:${userId}:${date}`;
  if ((await redisClient.set(key, '1', 'EX', DEDUPE_TTL_SECONDS, 'NX')) !== 'OK') return;

  try {
    await UserActiveDays.bulkCreate([{ userId, date }], { ignoreDuplicates: true });
  } catch (error) {
    // Free the key so the next request retries instead of losing the day.
    await redisClient.del(key);
    throw error;
  }
};

/** Fire-and-forget: never delays or fails the request it is called from. */
export const recordUserActiveDay = ({ userId }: { userId: number }): void => {
  writeActiveDay({ userId }).catch((error) => {
    logger.warn('Failed to record user active day', { userId, error: (error as Error).message });
  });
};
