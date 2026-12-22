import { useUnreadNotificationsCount } from '@/composable/data-queries/notifications';
import { type BadgeNavigator, applyAppBadge } from '@/service-worker/handlers';
import { onScopeDispose, watch } from 'vue';

export const syncAppBadge = async ({
  count,
  nav = navigator as BadgeNavigator,
}: {
  count: number;
  nav?: BadgeNavigator;
}): Promise<void> => {
  try {
    await applyAppBadge({ nav, count });
  } catch {
    // The badge is decoration; permission or an uninstalled app can reject it.
  }
};

/** Keeps the app icon badge in step with the polled unread count. */
export const useAppBadge = () => {
  const { data: unreadCount } = useUnreadNotificationsCount();

  watch(
    unreadCount,
    (count) => {
      if (typeof count === 'number') void syncAppBadge({ count });
    },
    { immediate: true },
  );

  // Leaving the signed-in layout (sign-out) must not leave the previous account's count on the icon.
  onScopeDispose(() => {
    void syncAppBadge({ count: 0 });
  });
};
