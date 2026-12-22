import {
  NOTIFICATION_TYPES,
  type NotificationModel,
  type NotificationType,
  type ShareInvitationNotificationPayload,
} from '@bt/shared/types';

type RenderableNotification = Pick<NotificationModel, 'type' | 'message' | 'payload'>;

const RECEIVED_TYPES: readonly NotificationType[] = [
  NOTIFICATION_TYPES.shareInvitationReceived,
  NOTIFICATION_TYPES.householdInvitationReceived,
];

/**
 * The text under the push title, mirroring what the bell shows: `@owner · resource` for a received
 * invitation, else the stored message. `null` means no body.
 */
export const renderPushBody = ({ notification }: { notification: RenderableNotification }): string | null => {
  if (!RECEIVED_TYPES.includes(notification.type)) return notification.message || null;

  const { owner, resourceName } = (notification.payload ?? {}) as Partial<ShareInvitationNotificationPayload>;
  return [owner?.username && `@${owner.username}`, resourceName].filter(Boolean).join(' · ') || null;
};
