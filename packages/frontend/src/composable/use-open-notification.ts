import { type NotificationStruct, getNotificationById } from '@/api/notifications';
import { useNotificationCenter } from '@/components/notification-center';
import { buildNotificationRoute } from '@/components/notifications-popover/build-notification-route';
import { useMarkNotificationAsRead } from '@/composable/data-queries/notifications';
import { isNotificationsPopoverOpen } from '@/composable/global-state/notifications-popover';
import { AuthError, isResourceMissingError } from '@/js/errors';
import { ROUTES_NAMES } from '@/routes/constants';
import { NOTIFICATION_STATUSES } from '@bt/shared/types';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

/**
 * One way to open a notification, shared by the bell (which already holds the row), a click relayed
 * from the service worker and the `/notifications/:id` page (both of which have only the id).
 */
export const useOpenNotification = () => {
  const router = useRouter();
  const { t } = useI18n();
  const { addErrorNotification } = useNotificationCenter();
  const markAsReadMutation = useMarkNotificationAsRead();

  /**
   * Marks an unread notification read and routes to its target.
   * Returns `false` when the type has no target, so the caller decides what to show instead.
   *
   * An external target opens in a new tab when the call comes from a click in the app. A click
   * relayed from the service worker or the `/notifications/:id` page carries no user gesture, so a
   * new tab would be blocked; those navigate the current tab instead.
   */
  const openNotification = ({
    notification,
    replace = false,
    externalInNewTab = true,
  }: {
    notification: NotificationStruct;
    replace?: boolean;
    externalInNewTab?: boolean;
  }): boolean => {
    if (notification.status === NOTIFICATION_STATUSES.unread) {
      markAsReadMutation.mutate({ id: notification.id });
    }

    const route = buildNotificationRoute(notification);
    if (!route) return false;

    if (route.kind === 'external') {
      if (externalInNewTab) {
        window.open(route.href, '_blank', 'noopener');
      } else if (replace) {
        window.location.replace(route.href);
      } else {
        window.location.href = route.href;
      }
    } else if (replace) {
      router.replace(route.to);
    } else {
      router.push(route.to);
    }

    return true;
  };

  const showDashboard = ({ replace }: { replace: boolean }) =>
    replace ? router.replace({ name: ROUTES_NAMES.home }) : router.push({ name: ROUTES_NAMES.home });

  /**
   * Loads the notification, then opens it. A missing one (never existed, wiped, another account's)
   * ends on the dashboard with a toast; a failed request ends there with the API client's toast.
   * A type with no target ends there too, with the bell open so the user can read it.
   */
  const openNotificationById = async ({ id, replace = false }: { id: string; replace?: boolean }): Promise<void> => {
    let notification: NotificationStruct | null;

    try {
      notification = await getNotificationById({ id });
    } catch (error) {
      // The API client already sends an expired session to sign-in.
      if (error instanceof AuthError) return;

      notification = null;
      if (!isResourceMissingError(error)) {
        await showDashboard({ replace });
        return;
      }
    }

    if (!notification) {
      addErrorNotification(t('notifications.notFound'));
      await showDashboard({ replace });
      return;
    }

    if (openNotification({ notification, replace, externalInNewTab: false })) return;

    await showDashboard({ replace });
    isNotificationsPopoverOpen.value = true;
  };

  return { openNotification, openNotificationById };
};
