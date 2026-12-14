import {
  NOTIFICATION_TYPES,
  type NotificationModel,
  type PushConfigResponse,
  RESOURCE_TYPES,
  SHARE_PERMISSIONS,
  SHARING_LIMITS,
  type ShareInvitationNotificationPayload,
  type PushDeviceDto,
  type SendTestPushResponse,
  type SubscribePushRequest,
  type SyncPushSubscriptionRequest,
  type SyncPushSubscriptionResponse,
  type UnsubscribePushRequest,
  type WebPushMessage,
} from '@bt/shared/types';
import { until } from '@common/helpers';
import {
  type CapturedPushRequest,
  PUSH_MOCK_KINDS,
  type PushMockKind,
  getCapturedPushRequests,
} from '@tests/mocks/web-push/mock-api';
import { decrypt } from 'http_ece';
import { createECDH, randomBytes } from 'node:crypto';

import { createAccount } from './account';
import { makeRequest } from './common';
import { getNotifications } from './notifications';
import { type SecondUserHandle, asUser, createShareInvitation, provisionSecondUserWithBaseCurrency } from './share';
import { getUserInfo } from './user';

/** Host the mocked push service answers on; the suite's allowlist admits `*.push.example.test`. */
export const TEST_PUSH_HOST = 'mock.push.example.test';

export interface BuiltPushSubscription {
  /** The request body for `POST /push/subscriptions` */
  body: SubscribePushRequest & { keys: { p256dh: string; auth: string } };
  /** The browser's private key, which the test needs to decrypt what the backend sends */
  privateKey: Buffer;
  publicKey: Buffer;
  authSecret: Buffer;
}

/**
 * A subscription as a browser would register it: a real P-256 key pair and a 16-byte auth
 * secret, both base64url. `path` becomes the endpoint path (the mocked push service picks its
 * answer from the first segment) and is made unique with a random suffix.
 */
export function buildPushSubscription({
  host = TEST_PUSH_HOST,
  path = 'ok',
  deviceLabel,
}: {
  host?: string;
  path?: string;
  deviceLabel?: string | null;
} = {}): BuiltPushSubscription {
  // An unknown kind would reach the mock as a 500 and look like a retry, not a typo.
  if (!PUSH_MOCK_KINDS.includes(path as PushMockKind)) throw new Error(`Unknown push mock kind "${path}"`);

  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const authSecret = randomBytes(16);

  return {
    body: {
      endpoint: `https://${host}/${path}/${randomBytes(12).toString('hex')}`,
      keys: {
        p256dh: ecdh.getPublicKey().toString('base64url'),
        auth: authSecret.toString('base64url'),
      },
      expirationTime: null,
      ...(deviceLabel !== undefined && { deviceLabel }),
    },
    privateKey: ecdh.getPrivateKey(),
    publicKey: ecdh.getPublicKey(),
    authSecret,
  };
}

export async function getPushConfig<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<PushConfigResponse, R>({ method: 'get', url: '/push/config', raw });
}

export async function subscribePush<R extends boolean | undefined = undefined>({
  payload,
  raw,
}: {
  payload: Partial<SubscribePushRequest> | Record<string, unknown>;
  raw?: R;
}) {
  return makeRequest<PushDeviceDto, R>({ method: 'post', url: '/push/subscriptions', payload, raw });
}

export async function syncPushSubscription<R extends boolean | undefined = undefined>({
  payload,
  raw,
}: {
  payload: SyncPushSubscriptionRequest;
  raw?: R;
}) {
  return makeRequest<SyncPushSubscriptionResponse, R>({
    method: 'post',
    url: '/push/subscriptions/sync',
    payload,
    raw,
  });
}

export async function listPushDevices<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<PushDeviceDto[], R>({ method: 'get', url: '/push/subscriptions', raw });
}

export async function deletePushDevice<R extends boolean | undefined = undefined>({
  id,
  raw,
}: {
  id: string;
  raw?: R;
}) {
  return makeRequest<void, R>({ method: 'delete', url: `/push/subscriptions/${id}`, raw });
}

export async function unsubscribePush<R extends boolean | undefined = undefined>({
  payload,
  raw,
}: {
  payload: UnsubscribePushRequest;
  raw?: R;
}) {
  return makeRequest<void, R>({ method: 'post', url: '/push/subscriptions/unsubscribe', payload, raw });
}

export async function sendTestPush<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<SendTestPushResponse, R>({ method: 'post', url: '/push/test', raw });
}

/**
 * Decrypts what the backend sent to a subscription (`aes128gcm`, RFC 8291) with the private
 * material `buildPushSubscription` returned, so a test asserts the exact payload.
 */
export function decryptPushBody({
  body,
  subscription,
}: {
  body: Buffer;
  subscription: BuiltPushSubscription;
}): WebPushMessage {
  const receiver = createECDH('prime256v1');
  receiver.setPrivateKey(subscription.privateKey);

  const plaintext = decrypt(body, { version: 'aes128gcm', privateKey: receiver, authSecret: subscription.authSecret });
  return JSON.parse(plaintext.toString('utf8')) as WebPushMessage;
}

/** The decrypted message of a captured request. */
export const decryptCapturedRequest = ({
  request,
  subscription,
}: {
  request: CapturedPushRequest;
  subscription: BuiltPushSubscription;
}): WebPushMessage => decryptPushBody({ body: request.body, subscription });

/** Rethrows `until`'s bare timeout with what the wait expected; any other error passes through. */
async function withTimeoutContext({ wait, context }: { wait: Promise<void>; context: () => string }): Promise<void> {
  try {
    await wait;
  } catch (error) {
    if (error instanceof Error && error.message === 'Timeout exceeded') {
      throw new Error(`Timeout exceeded: ${context()}`, { cause: error });
    }
    throw error;
  }
}

/**
 * Waits until the mocked push service has seen `count` requests (for `endpoint` when given) and
 * returns the matching ones.
 */
export async function waitForPushRequests({
  count,
  endpoint,
  timeout = 8000,
}: {
  count: number;
  endpoint?: string;
  timeout?: number;
}): Promise<CapturedPushRequest[]> {
  await withTimeoutContext({
    wait: until(() => getCapturedPushRequests({ endpoint }).length >= count, { timeout, interval: 25 }),
    context: () =>
      `expected ${count} push request(s) to ${endpoint ?? 'any endpoint'}, captured ${getCapturedPushRequests({ endpoint }).length}`,
  });
  return getCapturedPushRequests({ endpoint });
}

/**
 * Sends the active user a share invitation from another user's fresh account, the producer that
 * pushes over HTTP. A new sender takes over once one reaches the per-owner daily send cap.
 * `notification` is the active user's bell row for it, `null` when their preferences dropped it.
 */
export function createPushInviter() {
  let sender: SecondUserHandle | null = null;
  let sent = 0;

  return async function invite(): Promise<{ notification: Omit<NotificationModel, 'userId'> | null }> {
    if (!sender || sent === SHARING_LIMITS.sendInvitationsPerOwnerPer24hTest) {
      sender = await provisionSecondUserWithBaseCurrency();
      sent = 0;
    }
    sent += 1;

    const { email } = await getUserInfo({ raw: true });
    const invitation = await asUser({
      cookies: sender.cookies,
      fn: async () => {
        const account = await createAccount({ raw: true });
        const response = await createShareInvitation({
          inviteeEmail: email!,
          resourceType: RESOURCE_TYPES.account,
          resourceId: account.id,
          permission: SHARE_PERMISSIONS.read,
        });
        if (response.statusCode !== 201) {
          throw new Error(`Share invitation failed: ${response.statusCode} ${JSON.stringify(response.body)}`);
        }
        return response.body.response;
      },
    });

    const received = await getNotifications({ type: NOTIFICATION_TYPES.shareInvitationReceived, raw: true });
    const notification = received.find(
      (item) => (item.payload as ShareInvitationNotificationPayload).invitationId === invitation.id,
    );
    return { notification: notification ?? null };
  };
}

export type PushInviter = ReturnType<typeof createPushInviter>;

/**
 * The barrier behind every "no push" case. Absence after a wait proves nothing while a job can
 * still be pending, so the case ends with an invitation pushed to the active user. Once its
 * request reaches the mock, the jobs queued before it have been decided.
 * Returns the sentinel's notification id and every request captured so far.
 */
export async function awaitSentinelPush({
  subscription,
  invite,
}: {
  subscription: BuiltPushSubscription;
  invite: PushInviter;
}): Promise<{ sentinelId: string; requests: CapturedPushRequest[] }> {
  const { notification } = await invite();
  if (!notification) throw new Error('The sentinel invitation created no notification');

  const { endpoint } = subscription.body;
  await withTimeoutContext({
    wait: until(
      () =>
        getCapturedPushRequests({ endpoint }).some(
          (request) =>
            decryptCapturedRequest({ request, subscription }).notification.data.notificationId === notification.id,
        ),
      { timeout: 8000, interval: 25 },
    ),
    context: () =>
      `expected the sentinel push ${notification.id} at ${endpoint}, captured ${getCapturedPushRequests({ endpoint }).length} request(s) there`,
  });

  return { sentinelId: notification.id, requests: getCapturedPushRequests() };
}

/** The notification id a captured request carries. */
export const notificationIdOf = ({
  request,
  subscription,
}: {
  request: CapturedPushRequest;
  subscription: BuiltPushSubscription;
}): string | undefined => decryptCapturedRequest({ request, subscription }).notification.data.notificationId;
