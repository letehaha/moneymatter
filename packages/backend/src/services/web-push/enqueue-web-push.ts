import { logger } from '@js/utils/logger';
import { withQueuePublishSpan } from '@js/utils/sentry';

import { getWebPushConfig } from './config';
import { FAN_OUT_JOB, fanOutJobOptions } from './push-job-options';
import { webPushQueue, webPushQueueName } from './push-queue';

const ENQUEUE_TIMEOUT_MS = 2000;

const withTimeout = async <T>({ promise, ms }: { promise: Promise<T>; ms: number }): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  // A call that loses the race may still reject later; without a handler that would crash the process.
  promise.catch(() => {});

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Queues the fan-out job of a committed notification. The bell entry is the source of truth, so a
 * failed or hung enqueue (with Redis down a BullMQ `add` never settles) only costs the push: it is
 * logged and swallowed. A no-op when Web Push is not configured.
 */
export const enqueueWebPush = async ({ notificationId }: { notificationId: string }): Promise<void> => {
  if (!getWebPushConfig()) return;

  try {
    await withTimeout({
      promise: withQueuePublishSpan({
        queueName: webPushQueueName,
        messageId: notificationId,
        payloadSize: 1,
        fn: (traceData) =>
          webPushQueue.add(FAN_OUT_JOB, { notificationId, ...traceData }, fanOutJobOptions({ notificationId })),
      }),
      ms: ENQUEUE_TIMEOUT_MS,
    });
  } catch (error) {
    logger.warn(`[Web Push] enqueue failed or timed out: ${error instanceof Error ? error.message : 'unknown'}`);
  }
};
