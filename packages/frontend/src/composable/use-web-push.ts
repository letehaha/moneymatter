import * as pushApi from '@/api/web-push';
import { urlBase64ToUint8Array } from '@/common/utils/base64url';
import { getDeviceName } from '@/common/utils/device-name';
import { getServiceWorkerRegistration, registerServiceWorker } from '@/common/utils/register-service-worker';
import {
  clearStoredEndpoint,
  getEndpointHash,
  getStoredEndpoint,
  setStoredEndpoint,
} from '@/common/utils/web-push-device';
import { type PushSupport, getPushSupport } from '@/common/utils/web-push-support';
import {
  pushConfigQueryOptions,
  usePushConfig,
  useSubscribePush,
  useUnsubscribePush,
} from '@/composable/data-queries/web-push';
import { useSafariDetection } from '@/composable/detect-safari';
import { isNotFoundError } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { useUserStore } from '@/stores';
import type { PushConfigResponse, SubscribePushRequest } from '@bt/shared/types';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, ref, shallowRef } from 'vue';

/**
 * - `checking`: the config or the worker registration is still loading.
 * - `server-disabled`: the instance has no VAPID keys.
 * - `unsupported` / `needs-home-screen` / `denied`: see `PushSupport`.
 * - `failed`: preparing this browser failed; `prepare()` retries.
 * - `off` / `on`: this device is not / is subscribed.
 */
export type WebPushState =
  | 'checking'
  | 'failed'
  | 'server-disabled'
  | 'unsupported'
  | 'needs-home-screen'
  | 'denied'
  | 'off'
  | 'on';

export type EnableResult = 'enabled' | 'denied' | 'dismissed' | 'tap-again' | 'failed';

const HOME_SCREEN_LABEL_SUFFIX = ' (Home Screen)';
const DEVICE_LABEL_FALLBACK = 'Browser';
const SERVICE_WORKER_READY_TIMEOUT_MS = 10_000;

// Module state: the dashboard layout reconciles on app load and the settings page reads the
// result, so both must see one subscription state. It belongs to one account (`stateOwnerId`): the
// SPA signs out and in without a page reload, so the next account must not inherit it.
const registration = shallowRef<ServiceWorkerRegistration | null>(null);
const support = ref<PushSupport>('unsupported');
const isSubscribed = ref(false);
const thisEndpointHash = ref<string | null>(null);
const needsTapAgain = ref(false);
const pushServiceBlock = ref<'brave' | 'unreachable' | null>(null);
const isPending = ref(false);
const prepareFailed = ref(false);
const stateOwnerId = ref<string | number | undefined>(undefined);
let syncOnLoadPromise: Promise<void> | null = null;
// Bumped by every reset, so a reconciliation that started under an earlier account can tell it is stale.
let stateEpoch = 0;

/** Clears the module state, for a new account and for specs that start each case from a fresh page load. */
export const resetWebPushState = () => {
  stateEpoch += 1;
  stateOwnerId.value = undefined;
  registration.value = null;
  support.value = 'unsupported';
  isSubscribed.value = false;
  thisEndpointHash.value = null;
  needsTapAgain.value = false;
  pushServiceBlock.value = null;
  isPending.value = false;
  prepareFailed.value = false;
  syncOnLoadPromise = null;
};

/** Hands the module state to `userId`, dropping what the previous account left behind. */
const claimState = ({ userId }: { userId: string | number }) => {
  if (stateOwnerId.value !== undefined && stateOwnerId.value !== userId) resetWebPushState();
  stateOwnerId.value = userId;
};

const refreshSupport = () => {
  support.value = getPushSupport();
};

const isPushUsable = (value: PushSupport): value is 'default' | 'granted' => value === 'default' || value === 'granted';

const reportError = ({ error, scope }: { error: unknown; scope: string }) =>
  captureException({
    error,
    context: { scope, ...(error instanceof Error && { name: error.name, message: error.message }) },
  });

const safeUnsubscribe = ({ subscription }: { subscription: PushSubscription | null | undefined }) =>
  subscription ? subscription.unsubscribe().catch(() => false) : Promise.resolve(false);

/** `navigator.serviceWorker.ready` never settles when the worker fails to activate. */
const waitForActiveWorker = (): Promise<ServiceWorkerRegistration> =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('The service worker did not activate')), SERVICE_WORKER_READY_TIMEOUT_MS),
    ),
  ]);

const hasSameKey = ({ subscription, key }: { subscription: PushSubscription; key: Uint8Array }): boolean => {
  const current = subscription.options?.applicationServerKey;
  if (!current || current.byteLength !== key.byteLength) return false;

  const currentBytes = new Uint8Array(current);
  return currentBytes.every((byte, index) => byte === key[index]);
};

const buildDeviceLabel = (): string => {
  const { isIOS, isPWA } = useSafariDetection();
  const name = getDeviceName({ fallback: DEVICE_LABEL_FALLBACK });

  return isIOS && isPWA ? `${name}${HOME_SCREEN_LABEL_SUFFIX}` : name;
};

/** `null` when the browser handed back a subscription without its keys. */
const toSubscribeRequest = ({
  subscription,
  oldEndpoint,
}: {
  subscription: PushSubscription;
  oldEndpoint?: string;
}): SubscribePushRequest | null => {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) return null;

  return {
    endpoint: json.endpoint,
    keys: { p256dh, auth },
    expirationTime: json.expirationTime ?? null,
    deviceLabel: buildDeviceLabel(),
    ...(oldEndpoint ? { oldEndpoint } : {}),
  };
};

export const useWebPush = () => {
  const queryClient = useQueryClient();
  const userStore = useUserStore();
  const { config, isError: isConfigError } = usePushConfig();
  const subscribeMutation = useSubscribePush();
  const unsubscribeMutation = useUnsubscribePush();

  refreshSupport();

  const currentUserId = () => userStore.user?.id;

  // False between an account change and the new account's first reconcile.
  const ownsState = () => stateOwnerId.value !== undefined && stateOwnerId.value === currentUserId();

  const state = computed<WebPushState>(() => {
    if (isConfigError.value) return 'server-disabled';
    if (!config.value) return 'checking';
    if (!config.value.enabled) return 'server-disabled';
    if (!isPushUsable(support.value)) return support.value;
    if (prepareFailed.value) return 'failed';
    if (!registration.value || !ownsState()) return 'checking';

    return isSubscribed.value ? 'on' : 'off';
  });

  const ensureConfig = (): Promise<PushConfigResponse> => queryClient.ensureQueryData(pushConfigQueryOptions);

  const markSubscribed = async ({ subscription }: { subscription: PushSubscription }) => {
    isSubscribed.value = true;
    pushServiceBlock.value = null;
    thisEndpointHash.value = await getEndpointHash({ endpoint: subscription.endpoint });
  };

  /** The browser holds no subscription: forget this device's state. The stored endpoint stays, since a rotation may be mid-flight. */
  const markNoBrowserSubscription = () => {
    isSubscribed.value = false;
    thisEndpointHash.value = null;
  };

  const markUnsubscribed = () => {
    markNoBrowserSubscription();
    const userId = currentUserId();
    if (userId !== undefined) clearStoredEndpoint({ userId });
  };

  /** Drops the browser subscription of a device the server does not know, without a server call. */
  const dropBrowserSubscription = async ({ subscription }: { subscription: PushSubscription }) => {
    await safeUnsubscribe({ subscription });
    markUnsubscribed();
  };

  /**
   * Returns the browser subscription when it uses the current VAPID key. A subscription made with
   * another key can never receive a push from this instance, and `subscribe()` would throw on it,
   * so it is removed here, outside the enable click, and the toggle stays off.
   */
  const inspectSubscription = async ({
    activeRegistration,
    vapidPublicKey,
  }: {
    activeRegistration: ServiceWorkerRegistration;
    vapidPublicKey: string;
  }): Promise<PushSubscription | null> => {
    const subscription = await activeRegistration.pushManager.getSubscription();
    if (!subscription) {
      markNoBrowserSubscription();
      return null;
    }

    if (hasSameKey({ subscription, key: urlBase64ToUint8Array({ value: vapidPublicKey }) })) return subscription;

    await safeUnsubscribe({ subscription });
    await unsubscribeMutation.mutateAsync({ endpoint: subscription.endpoint, silent: true }).catch(() => undefined);
    markUnsubscribed();

    return null;
  };

  /** Tells the server about the browser's subscription: a rotation when the endpoint moved, else a sync. */
  const reconcileWithServer = async ({
    subscription,
    userId,
  }: {
    subscription: PushSubscription;
    userId: string | number;
  }) => {
    const storedEndpoint = getStoredEndpoint({ userId });
    const startEpoch = stateEpoch;

    try {
      if (storedEndpoint && storedEndpoint !== subscription.endpoint) {
        const payload = toSubscribeRequest({ subscription, oldEndpoint: storedEndpoint });
        if (!payload) return;

        await subscribeMutation.mutateAsync({ payload, silent: true });
        if (stateEpoch !== startEpoch) return;

        setStoredEndpoint({ userId, endpoint: subscription.endpoint });
        await markSubscribed({ subscription });
        return;
      }

      const { known } = await pushApi.syncPushSubscription({ endpoint: subscription.endpoint });
      // The account changed while the request was in flight: its answer is not for the next account.
      if (stateEpoch !== startEpoch) return;

      if (known) {
        setStoredEndpoint({ userId, endpoint: subscription.endpoint });
        await markSubscribed({ subscription });
      } else {
        await dropBrowserSubscription({ subscription });
      }
    } catch (error) {
      if (stateEpoch !== startEpoch) return;
      // The row is gone under both endpoints: the device was removed elsewhere and stays removed.
      if (!isNotFoundError(error)) throw error;
      await dropBrowserSubscription({ subscription });
    }
  };

  const runSyncOnLoad = async ({ userId }: { userId: string | number }) => {
    const startEpoch = stateEpoch;

    refreshSupport();
    if (!isPushUsable(support.value)) return;

    const { enabled, vapidPublicKey } = await ensureConfig();
    if (!enabled || !vapidPublicKey) return;

    // A registration exists only once the Notifications settings page has been opened here; the app load never creates one.
    const existing = await getServiceWorkerRegistration();
    if (!existing) return;

    const activeRegistration = await waitForActiveWorker();
    if (stateEpoch !== startEpoch) return;
    registration.value = activeRegistration;

    const subscription = await inspectSubscription({ activeRegistration, vapidPublicKey });
    if (subscription && stateEpoch === startEpoch) await reconcileWithServer({ subscription, userId });
  };

  /**
   * App-load reconcile, once per page load and account: signing out and in as someone else in the
   * same tab starts it over, and a failed run is retried by the next call. Never rejects, prompts,
   * registers a worker or enrols a device.
   */
  const startSync = (): Promise<void> => {
    const userId = currentUserId();
    if (userId === undefined) return Promise.resolve();

    claimState({ userId });
    if (!syncOnLoadPromise) {
      const run: Promise<void> = runSyncOnLoad({ userId }).catch((error) => {
        if (syncOnLoadPromise === run) syncOnLoadPromise = null;
        throw error;
      });
      syncOnLoadPromise = run;
    }

    return syncOnLoadPromise;
  };

  const syncOnLoad = (): Promise<void> =>
    startSync().catch((error) => {
      if (!isNotFoundError(error)) reportError({ error, scope: 'web-push:sync-on-load' });
    });

  /**
   * Settings page mount: registers the worker and waits until it is active, so the enable click can
   * call `pushManager.subscribe()` as its first await (Safari drops the user gesture otherwise).
   * Never rejects: a failure puts the state in `failed`, and calling it again retries.
   */
  const prepare = async (): Promise<void> => {
    prepareFailed.value = false;

    try {
      // Not `syncOnLoad`: a failed reconcile must show `failed`, not `off` for a subscribed device.
      await startSync().catch((error) => {
        if (!isNotFoundError(error)) throw error;
      });
      if (!isPushUsable(support.value)) return;

      const { enabled, vapidPublicKey } = await ensureConfig();
      if (!enabled || !vapidPublicKey) return;

      if (!registration.value) {
        const registered = await registerServiceWorker();
        if (!registered) throw new Error('The service worker could not be registered');

        registration.value = await waitForActiveWorker();
      }

      await inspectSubscription({ activeRegistration: registration.value, vapidPublicKey });
    } catch (error) {
      prepareFailed.value = true;
      reportError({ error, scope: 'web-push:prepare' });
    }
  };

  /**
   * Resolves with the outcome the caller toasts. Rejects only when the subscribe request fails,
   * with its error, so the caller can show the server's message.
   */
  const enable = async (): Promise<EnableResult> => {
    const activeRegistration = registration.value;
    const vapidPublicKey = config.value?.vapidPublicKey;
    if (!activeRegistration || !vapidPublicKey) return 'failed';

    let applicationServerKey: Uint8Array<ArrayBuffer>;
    try {
      applicationServerKey = urlBase64ToUint8Array({ value: vapidPublicKey });
    } catch (error) {
      reportError({ error, scope: 'web-push:vapid-key' });
      return 'failed';
    }

    isPending.value = true;
    needsTapAgain.value = false;
    pushServiceBlock.value = null;

    try {
      let subscription: PushSubscription;

      try {
        // The first await of the click: it raises the permission prompt inside the user gesture.
        subscription = await activeRegistration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      } catch (error) {
        refreshSupport();

        if (error instanceof DOMException && error.name === 'InvalidStateError') {
          // A subscription under another key is still there: remove it now, the next tap has its own gesture.
          const stale = await activeRegistration.pushManager.getSubscription().catch(() => null);
          await safeUnsubscribe({ subscription: stale });
          needsTapAgain.value = true;
          return 'tap-again';
        }

        if (support.value === 'denied') return 'denied';
        // The prompt was closed without an answer.
        if (support.value === 'default') return 'dismissed';

        // The push service refused or could not be reached. Brave refuses until "Use Google services for push
        // messaging" is on; elsewhere it is a VPN, firewall or blocker, or a browser without a push service.
        if (error instanceof Error && error.name === 'AbortError') {
          const isBrave = 'brave' in navigator;
          pushServiceBlock.value = isBrave ? 'brave' : 'unreachable';
          if (isBrave) return 'failed';
        }

        reportError({ error, scope: 'web-push:subscribe' });
        return 'failed';
      }

      refreshSupport();

      const payload = toSubscribeRequest({ subscription });
      if (!payload) {
        await safeUnsubscribe({ subscription });
        return 'failed';
      }

      try {
        await subscribeMutation.mutateAsync({ payload, silent: true });
      } catch (error) {
        await safeUnsubscribe({ subscription });
        throw error;
      }

      const userId = currentUserId();
      if (userId !== undefined) setStoredEndpoint({ userId, endpoint: subscription.endpoint });
      await markSubscribed({ subscription });

      return 'enabled';
    } finally {
      isPending.value = false;
    }
  };

  /** Removes the browser subscription, then the server row. The server call is silent: the caller shows the error. */
  const disable = async (): Promise<void> => {
    const activeRegistration = registration.value;
    if (!activeRegistration) return;

    isPending.value = true;

    try {
      const subscription = await activeRegistration.pushManager.getSubscription();
      if (subscription && !(await subscription.unsubscribe())) {
        throw new Error('The browser kept the push subscription');
      }
      markUnsubscribed();

      if (subscription) await unsubscribeMutation.mutateAsync({ endpoint: subscription.endpoint, silent: true });
    } finally {
      isPending.value = false;
    }
  };

  /**
   * The worker rotated the subscription itself and told the page; there is no request to make.
   * Only a user who registered this browser (has a stored endpoint) takes the new one, so a
   * rotation never attaches the subscription to an account that did not opt in.
   */
  const handleEndpointChanged = async ({ endpoint }: { endpoint: string }): Promise<void> => {
    const userId = currentUserId();
    if (userId === undefined || getStoredEndpoint({ userId }) === null) return;

    setStoredEndpoint({ userId, endpoint });
    thisEndpointHash.value = await getEndpointHash({ endpoint });
  };

  const isThisDevice = ({ endpointHash }: { endpointHash: string }): boolean =>
    ownsState() && thisEndpointHash.value !== null && endpointHash === thisEndpointHash.value;

  return {
    state,
    isPending,
    needsTapAgain,
    pushServiceBlock,
    config,
    prepare,
    syncOnLoad,
    enable,
    disable,
    handleEndpointChanged,
    isThisDevice,
  };
};
