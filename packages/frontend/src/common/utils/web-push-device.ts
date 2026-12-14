import { unsubscribeEndpointRaw } from '@/api/web-push';
import { getServiceWorkerRegistration } from '@/common/utils/register-service-worker';

const STORED_ENDPOINT_KEY_PREFIX = 'web-push-endpoint:';
const ENDPOINT_HASH_LENGTH = 16;
const LOCAL_STEP_TIMEOUT_MS = 2000;
const SERVER_STEP_TIMEOUT_MS = 3000;

const storedEndpointKey = ({ userId }: { userId: string | number }) => `${STORED_ENDPOINT_KEY_PREFIX}${userId}`;

/**
 * The endpoint this browser last registered for the user. A service worker cannot write
 * `localStorage`, so after a rotation the page learns the new endpoint from the worker's message.
 * Storage can be blocked or throw, so every access is guarded and falls back to "nothing stored".
 */
export const getStoredEndpoint = ({ userId }: { userId: string | number }): string | null => {
  try {
    return localStorage.getItem(storedEndpointKey({ userId }));
  } catch {
    return null;
  }
};

export const setStoredEndpoint = ({ userId, endpoint }: { userId: string | number; endpoint: string }): void => {
  try {
    localStorage.setItem(storedEndpointKey({ userId }), endpoint);
  } catch {
    // Without storage the next load falls back to `/sync`, which never re-enrols a device.
  }
};

export const clearStoredEndpoint = ({ userId }: { userId: string | number }): void => {
  try {
    localStorage.removeItem(storedEndpointKey({ userId }));
  } catch {
    // Nothing stored that could be stale.
  }
};

/** Matches the backend's `endpointHash`: the first 16 hex characters of SHA-256 over the endpoint. */
export const getEndpointHash = async ({ endpoint }: { endpoint: string }): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, ENDPOINT_HASH_LENGTH);
};

const getExistingSubscription = async (): Promise<PushSubscription | null> => {
  if (!('serviceWorker' in navigator)) return null;

  const registration = await getServiceWorkerRegistration();

  return (await registration?.pushManager?.getSubscription()) ?? null;
};

/** Settles with `fallback` after `timeoutMs`; a step that never settles is abandoned. */
const settleWithin = <T>({ step, timeoutMs, fallback }: { step: Promise<T>; timeoutMs: number; fallback: T }) =>
  Promise.race([step, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), timeoutMs))]);

/**
 * Removes this device on an explicit sign-out: the browser subscription first, as it is local and
 * is what stops delivery, then the server row (a plain `fetch`, so a 401 cannot re-enter `logout()`),
 * then the stored endpoint. Each step is best-effort with its own timeout, so sign-out never waits
 * on a push service or a dead network.
 */
export const removeThisDevice = async ({ userId }: { userId: string | number | undefined }): Promise<void> => {
  try {
    const subscription = await settleWithin({
      step: getExistingSubscription().catch(() => null),
      timeoutMs: LOCAL_STEP_TIMEOUT_MS,
      fallback: null,
    });
    if (!subscription) return;

    const { endpoint } = subscription;
    await settleWithin({
      step: subscription.unsubscribe().catch(() => false),
      timeoutMs: LOCAL_STEP_TIMEOUT_MS,
      fallback: false,
    });
    await unsubscribeEndpointRaw({ endpoint, signal: AbortSignal.timeout(SERVER_STEP_TIMEOUT_MS) }).catch(() => false);
  } finally {
    if (userId !== undefined) clearStoredEndpoint({ userId });
  }
};
