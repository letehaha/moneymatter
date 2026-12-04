import { ACCOUNT_STATUSES } from '@bt/shared/types';
import { type MaybeRefOrGetter, computed, toValue } from 'vue';

import { useLoans } from './data-queries/loans';

/** The caller's loans secured by an asset or vehicle account. */
export const useLoansSecuredBy = ({
  accountId,
  enabled = true,
  excludeArchived = false,
}: {
  accountId: MaybeRefOrGetter<string | undefined>;
  enabled?: MaybeRefOrGetter<boolean>;
  /** Archived loans are debts the user stopped tracking, but they still hold the link. */
  excludeArchived?: boolean;
}) => {
  const { data, isLoading, isLoadingError, refetch } = useLoans({ enabled: computed(() => toValue(enabled)) });

  const loans = computed(() => {
    const id = toValue(accountId);
    if (!id) return [];
    return (data.value ?? []).filter(
      (loan) =>
        loan.loanDetails.securedByAccountId === id && !(excludeArchived && loan.status === ACCOUNT_STATUSES.archived),
    );
  });

  return { loans, isLoading, isLoadingError, refetch };
};
