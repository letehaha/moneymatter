import { type NotificationType } from './notifications';

/** Top-level discriminator of a Declarative Web Push message. */
export const DECLARATIVE_WEB_PUSH_MAGIC = 8030;

export const WEB_PUSH_MESSAGE_KINDS = {
  notification: 'notification',
  test: 'test',
} as const;

export type WebPushMessageKind = (typeof WEB_PUSH_MESSAGE_KINDS)[keyof typeof WEB_PUSH_MESSAGE_KINDS];

/** What the service worker and the app read back from `notification.data`. */
export interface WebPushNotificationData {
  v: 1;
  kind: WebPushMessageKind;
  notificationId?: string;
  type?: NotificationType;
  /** App route, e.g. `/notifications/<id>` */
  path: string;
  unreadCount: number;
}

/**
 * Payload sent to the push service: the Declarative Web Push JSON with `mutable: true`, so
 * browsers with declarative support still run the worker's `push` handler.
 */
export interface WebPushMessage {
  web_push: typeof DECLARATIVE_WEB_PUSH_MAGIC;
  mutable: true;
  notification: {
    title: string;
    body?: string;
    /** Absolute URL the browser opens when it shows the notification itself */
    navigate: string;
    lang: string;
    tag: string;
    silent: false;
    data: WebPushNotificationData;
  };
}

export interface PushConfigResponse {
  enabled: boolean;
  vapidPublicKey: string | null;
}

/** `PushSubscription.toJSON()` plus the app-level fields. */
export interface SubscribePushRequest {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  expirationTime?: number | null;
  deviceLabel?: string | null;
  /** Set only by a rotation: the endpoint this subscription replaces. */
  oldEndpoint?: string;
}

export interface PushDeviceDto {
  id: string;
  deviceLabel: string | null;
  endpointHost: string;
  /** First 16 hex characters of SHA-256 over the endpoint */
  endpointHash: string;
  createdAt: string;
  lastSeenAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  failureCount: number;
}

export interface SyncPushSubscriptionRequest {
  endpoint: string;
}

export interface SyncPushSubscriptionResponse {
  known: boolean;
}

export interface UnsubscribePushRequest {
  endpoint: string;
}

export interface SendTestPushResponse {
  sent: number;
  failed: number;
  removed: number;
}
