import { getOAuthAuthorizeUrl } from '@/api/mcp';
import { useAuthStore, useCurrenciesStore, useUserStore } from '@/stores';
import { storeToRefs } from 'pinia';
import { NavigationGuard } from 'vue-router';

import { ROUTES_NAMES } from './constants';

export const billingPageGuard: NavigationGuard = async () => {
  const authStore = useAuthStore();

  // canSeeBilling reads the user's role, so the session (which loads the user) must settle first.
  if (!authStore.isSessionChecked) {
    await authStore.validateSession();
  }

  const { canSeeBilling } = storeToRefs(useUserStore());

  return canSeeBilling.value || { name: ROUTES_NAMES.settings };
};

export const authPageGuard: NavigationGuard = async (to) => {
  const authStore = useAuthStore();

  if (!authStore.isSessionChecked) {
    await authStore.validateSession();
  }

  if (authStore.isLoggedIn) {
    // If arriving from an OAuth authorize flow (e.g. Claude.ai MCP), skip the
    // login page and redirect straight to better-auth's authorize endpoint so
    // the user goes to the consent screen.
    if (to.query.response_type && to.query.client_id) {
      const queryParams: Record<string, string> = {};
      for (const [key, value] of Object.entries(to.query)) {
        if (value) queryParams[key] = String(value);
      }
      window.location.href = getOAuthAuthorizeUrl({ queryParams });
      return false;
    }
    return '/dashboard';
  }
  return true;
};

export const baseCurrencyExists: NavigationGuard = () => {
  const { isBaseCurrencyExists } = storeToRefs(useCurrenciesStore());

  return isBaseCurrencyExists.value || '/welcome';
};

export const redirectRouteGuard: NavigationGuard = async (to) => {
  const authStore = useAuthStore();

  if (!authStore.isSessionChecked) {
    await authStore.validateSession();
  }

  return authStore.isLoggedIn || { path: '/sign-in', query: { redirect: to.fullPath } };
};
