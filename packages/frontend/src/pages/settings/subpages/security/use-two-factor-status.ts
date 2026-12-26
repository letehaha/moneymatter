import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { UnexpectedError } from '@/js/errors';
import { authClient } from '@/lib/auth-client';
import { useUserStore } from '@/stores';
import { FEATURES } from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

export const useTwoFactorStatus = () => {
  const userStore = useUserStore();
  const query = useQuery({
    queryKey: VUE_QUERY_CACHE_KEYS.authTwoFactorStatus,
    queryFn: async () => {
      // The cookie cache would hide a change made in another browser.
      const { data, error } = await authClient.getSession({ query: { disableCookieCache: true } });
      if (error) throw new UnexpectedError(error.message, error);
      return Boolean(data?.user.twoFactorEnabled);
    },
  });
  const isEnabled = computed(() => query.data.value === true);
  // An account that stopped paying must still reach the page to turn two-factor off, also when its
  // status could not be read. `isError` alone turns false during a retry and would hide the page.
  const isAvailable = computed(
    () =>
      userStore.hasFeature(FEATURES.two_factor) ||
      isEnabled.value ||
      (!query.isSuccess.value && query.errorUpdateCount.value > 0),
  );

  return { query, isEnabled, isAvailable };
};
