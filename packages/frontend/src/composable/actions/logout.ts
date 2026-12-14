import { ROUTES_NAMES } from '@/routes';
import { useAuthStore } from '@/stores';
import { useRouter } from 'vue-router';

export const useLogout = () => {
  const router = useRouter();
  const { logout } = useAuthStore();

  const logOutHandler = async () => {
    // An explicit sign-out also removes this device's push subscription. Awaited, so the auth guard
    // does not see the session still alive and bounce the sign-in route back to the dashboard.
    await logout({ disablePush: true });
    // Use replace instead of push to prevent going back to authenticated pages
    await router.replace({ name: ROUTES_NAMES.signIn });
  };

  return logOutHandler;
};
