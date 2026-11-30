import { type MaybeRefOrGetter, computed, toValue } from 'vue';

import { useLoans } from './data-queries/loans';

/** The caller's loans secured by an asset or vehicle account. */
export const useLoansSecuredBy = ({
  accountId,
  enabled = true,
}: {
  accountId: MaybeRefOrGetter<string | undefined>;
  enabled?: MaybeRefOrGetter<boolean>;
}) => {
  const { data, isLoading, isLoadingError, refetch } = useLoans({ enabled: computed(() => toValue(enabled)) });

  const loans = computed(() => {
    const id = toValue(accountId);
    return id ? (data.value ?? []).filter((loan) => loan.loanDetails.securedByAccountId === id) : [];
  });

  return { loans, isLoading, isLoadingError, refetch };
};
