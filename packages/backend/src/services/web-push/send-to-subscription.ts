import type { WebPushMessage } from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import { captureException } from '@js/utils/sentry';
import PushSubscriptions from '@models/push-subscriptions.model';
import { literal } from 'sequelize';
import { sendNotification } from 'web-push';

import { type SendResultKind, classifySendResult, readStatusCode } from './classify-send-result';
import { getWebPushConfig } from './config';
import { normalizePushEndpoint } from './endpoint-allowlist';

type PushUrgency = 'very-low' | 'low' | 'normal' | 'high';

/** Consecutive `rejected` results after which a subscription is deleted. */
export const MAX_CONSECUTIVE_REJECTIONS = 10;

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_LOGGED_BODY_LENGTH = 300;
const INSTANCE_FAILURE_REPORT_INTERVAL_MS = 60 * 60 * 1000;

// Only these are worth a retry. Anything else without a status (a web-push validation or
// encryption error, a bug of ours) would fail the same way every time, so it is thrown.
const TRANSPORT_ERROR_CODES: ReadonlySet<string> = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EPIPE',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EPROTO',
]);
// web-push destroys a timed-out request with this message and no code.
const SOCKET_TIMEOUT_MESSAGE = 'Socket timeout';

// Instance-side refusals (a bad key, clock skew, an allowlist change) repeat for every send, so
// each (host, reason) is reported at most once an hour.
const lastInstanceFailureReport = new Map<string, number>();

const shouldReportInstanceFailure = ({ key }: { key: string }): boolean => {
  const now = Date.now();
  const last = lastInstanceFailureReport.get(key);
  if (last !== undefined && now - last < INSTANCE_FAILURE_REPORT_INTERVAL_MS) return false;
  lastInstanceFailureReport.set(key, now);
  return true;
};

type SendableSubscription = Pick<PushSubscriptions, 'id' | 'endpoint' | 'p256dh' | 'auth' | 'vapidKeyId'>;

const hostOf = ({ endpoint }: { endpoint: string }): string => {
  try {
    return new URL(endpoint).host;
  } catch {
    return 'invalid-endpoint';
  }
};

// Every write passes `transaction: null`: the sender runs on the worker path, where cls-hooked can
// hand a query a concurrent request's already-committed transaction.
//
// Every write is scoped to the row's id AND the endpoint the send used. A browser rotation keeps the
// id and swaps the endpoint, so a late answer for the old endpoint cannot touch the refreshed row.
const recordFailure = async ({
  id,
  endpoint,
  statusCode,
  countRejection,
}: {
  id: string;
  endpoint: string;
  statusCode: number | null;
  countRejection: boolean;
}): Promise<void> => {
  const now = new Date();

  if (!countRejection) {
    await PushSubscriptions.update(
      { lastFailureAt: now, lastFailureStatus: statusCode },
      { where: { id, endpoint }, transaction: null },
    );
    return;
  }

  const [, rows] = await PushSubscriptions.update(
    { failureCount: literal('"failureCount" + 1'), lastFailureAt: now, lastFailureStatus: statusCode },
    { where: { id, endpoint }, returning: true, transaction: null },
  );

  if (rows[0] && rows[0].failureCount >= MAX_CONSECUTIVE_REJECTIONS) {
    await PushSubscriptions.destroy({ where: { id, endpoint }, transaction: null });
    logger.info(`[Web Push] Removed subscription ${id} after ${MAX_CONSECUTIVE_REJECTIONS} consecutive rejections`);
  }
};

const isTransportError = ({ error }: { error: unknown }): boolean => {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return (typeof code === 'string' && TRANSPORT_ERROR_CODES.has(code)) || message === SOCKET_TIMEOUT_MESSAGE;
};

interface FailureDetails {
  message?: string;
  code?: string;
  /** The push service's response body, truncated */
  body?: string;
}

// The error is never logged whole: a WebPushError carries the endpoint, a capability URL.
const readFailureDetails = ({ error }: { error: unknown }): FailureDetails => {
  const { message, code, body } = (error ?? {}) as { message?: unknown; code?: unknown; body?: unknown };
  return {
    ...(typeof message === 'string' && { message }),
    ...(typeof code === 'string' && { code }),
    ...(typeof body === 'string' && body && { body: body.slice(0, MAX_LOGGED_BODY_LENGTH) }),
  };
};

const formatFailure = ({ statusCode, failure }: { statusCode: number | undefined; failure: FailureDetails }) =>
  [`status ${statusCode ?? 'none'}`, failure.code, failure.message, failure.body && `body: ${failure.body}`]
    .filter(Boolean)
    .join(', ');

const reportInstanceFailure = ({
  host,
  statusCode,
  failure,
}: {
  host: string;
  statusCode: number | undefined;
  failure: FailureDetails;
}): void => {
  if (!shouldReportInstanceFailure({ key: `${host}:${statusCode}` })) return;

  const message = `[Web Push] ${host} refused this instance's push request (${formatFailure({ statusCode, failure })}). Check the VAPID keys, the server clock and the payload size.`;
  logger.warn(message);
  captureException({ error: new Error(message), context: { host, statusCode, body: failure.body } });
};

/**
 * The Topic header as every push service accepts it. RFC 8030 allows the URL-safe base64 alphabet
 * up to 32 characters, but Apple answers `400 BadWebPushTopic` to `-` and `_`, so only letters and
 * digits are kept.
 */
const toPushTopic = ({ topic }: { topic: string }): string => topic.replace(/[^A-Za-z0-9]/g, '').slice(0, 32);

/**
 * Sends one Web Push message to one device, applies the outcome to its row and returns its class:
 * - another VAPID key, or 404/410: the row is deleted (`gone`);
 * - an endpoint the allowlist refuses, or 401/403/413: recorded, never counted (`instance`);
 * - any 2xx: `lastSuccessAt` stamped, `failureCount` reset (`ok`);
 * - 400: counted, the row deleted at the tenth in a row (`rejected`);
 * - any other status or a transport error: `retry`, recorded only on the last attempt.
 * Any other error is thrown.
 */
export const sendToSubscription = async ({
  subscription,
  payload,
  ttl,
  urgency,
  topic,
  recordTransientFailure,
}: {
  subscription: SendableSubscription;
  payload: WebPushMessage;
  /** Seconds the push service keeps the message for an offline device */
  ttl: number;
  urgency: PushUrgency;
  /** Lets the push service coalesce a retry with its pending original; normalised by `toPushTopic` */
  topic: string;
  /** True on the last attempt of a delivery (or on a path without retries) */
  recordTransientFailure: boolean;
}): Promise<SendResultKind> => {
  const config = getWebPushConfig();
  const host = hostOf({ endpoint: subscription.endpoint });

  if (!config) {
    logger.warn(`[Web Push] Not sending to subscription ${subscription.id}: Web Push is not configured`);
    return 'instance';
  }

  if (subscription.vapidKeyId !== config.keyId) {
    await PushSubscriptions.destroy({
      where: { id: subscription.id, endpoint: subscription.endpoint },
      transaction: null,
    });
    logger.info(`[Web Push] Removed subscription ${subscription.id} made under another VAPID key`);
    return 'gone';
  }

  // The request goes to this normalized URL, never to the stored string, so check and use cannot diverge.
  const target = normalizePushEndpoint({ endpoint: subscription.endpoint });
  if (!target) {
    if (shouldReportInstanceFailure({ key: `${host}:not-allowed` })) {
      logger.warn(
        `[Web Push] Subscriptions on ${host} are not sent to: the host is not allowed by WEB_PUSH_ALLOWED_HOSTS. They are kept, not counted as rejections.`,
      );
    }
    await recordFailure({
      id: subscription.id,
      endpoint: subscription.endpoint,
      statusCode: null,
      countRejection: false,
    });
    return 'instance';
  }

  let statusCode: number | undefined;
  let kind: SendResultKind;
  let failure: FailureDetails = {};
  try {
    const response = await sendNotification(
      { endpoint: target, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      JSON.stringify(payload),
      {
        TTL: ttl,
        urgency,
        topic: toPushTopic({ topic }),
        timeout: REQUEST_TIMEOUT_MS,
        vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
      },
    );
    statusCode = response.statusCode;
    kind = classifySendResult({ statusCode });
  } catch (error) {
    statusCode = readStatusCode({ error });
    if (statusCode === undefined && !isTransportError({ error })) throw error;
    kind = classifySendResult({ statusCode });
    failure = readFailureDetails({ error });
  }

  switch (kind) {
    case 'ok':
      // The push service has the message. A failing write here must not fail the job: BullMQ would
      // retry it and send the same notification again.
      try {
        await PushSubscriptions.update(
          { lastSuccessAt: new Date(), failureCount: 0 },
          { where: { id: subscription.id, endpoint: subscription.endpoint }, transaction: null },
        );
      } catch (error) {
        const writeError = error instanceof Error ? error : new Error(String(error));
        logger.error({
          message: `[Web Push] Delivered to subscription ${subscription.id} but could not record it`,
          error: writeError,
        });
        captureException({ error: writeError, context: { subscriptionId: subscription.id } });
      }
      break;
    case 'gone':
      await PushSubscriptions.destroy({
        where: { id: subscription.id, endpoint: subscription.endpoint },
        transaction: null,
      });
      logger.info(
        `[Web Push] Removed subscription ${subscription.id} (${host} answered ${formatFailure({ statusCode, failure })})`,
      );
      break;
    case 'rejected':
      logger.warn(
        `[Web Push] ${host} rejected subscription ${subscription.id} (${formatFailure({ statusCode, failure })})`,
      );
      await recordFailure({
        id: subscription.id,
        endpoint: subscription.endpoint,
        statusCode: statusCode ?? null,
        countRejection: true,
      });
      break;
    case 'instance':
      reportInstanceFailure({ host, statusCode, failure });
      await recordFailure({
        id: subscription.id,
        endpoint: subscription.endpoint,
        statusCode: statusCode ?? null,
        countRejection: false,
      });
      break;
    case 'retry':
      logger.warn(
        `[Web Push] ${host} did not accept the push for subscription ${subscription.id} (${formatFailure({ statusCode, failure })})`,
      );
      if (recordTransientFailure) {
        await recordFailure({
          id: subscription.id,
          endpoint: subscription.endpoint,
          statusCode: statusCode ?? null,
          countRejection: false,
        });
      }
      break;
  }

  return kind;
};
