import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { UnexpectedError } from '@/js/errors';
import { authClient } from '@/lib/auth-client';
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

export const useAuthAccounts = () => {
  const query = useQuery({
    queryKey: VUE_QUERY_CACHE_KEYS.authAccounts,
    queryFn: async () => {
      const { data, error } = await authClient.listAccounts();
      if (error) throw new UnexpectedError(error.message, error);
      return data;
    },
  });
  const accounts = computed(() => query.data.value ?? []);
  const hasPassword = computed(() => accounts.value.some((account) => account.providerId === 'credential'));

  return { query, accounts, hasPassword };
};
