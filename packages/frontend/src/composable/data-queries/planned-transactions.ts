import { editTransaction, loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { useInvalidatingMutation } from '@/composable/data-queries/use-invalidating-mutation';
import { SORT_DIRECTIONS, TRANSACTION_SORT_FIELD, TransactionModel } from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { isFuture } from 'date-fns';
import { type MaybeRefOrGetter, computed, toValue } from 'vue';

/** How many pending plans the upcoming surfaces read at once. */
export const PENDING_PLANNED_LIMIT = 20;

const PENDING_PLANNED_KEY = VUE_QUERY_CACHE_KEYS.pendingPlannedTransactions;

/**
 * Planned rows the bank hasn't confirmed yet, oldest first: a merge clears the
 * `isPlanned` flag, so everything this returns is still pending. Oldest-first puts
 * the plans whose match window has run out at the top, where they need attention.
 *
 * No `placeholderData`: it parks the query in `success`, leaving callers unable to tell
 * "still loading" or "failed" apart from "no pending plans".
 */
export const usePendingPlannedTransactions = ({ enabled }: { enabled?: MaybeRefOrGetter<boolean> } = {}) => {
  const query = useQuery({
    queryKey: PENDING_PLANNED_KEY,
    queryFn: () =>
      loadTransactions({
        isPlanned: true,
        limit: PENDING_PLANNED_LIMIT,
        offset: 0,
        sortBy: TRANSACTION_SORT_FIELD.time,
        order: SORT_DIRECTIONS.asc,
      }),
    enabled: computed(() => (enabled === undefined ? true : toValue(enabled))),
    staleTime: 60_000,
  });

  const plans = computed<TransactionModel[]>(() => query.data.value ?? []);

  return { ...query, plans };
};

export const useConfirmPlan = () =>
  useInvalidatingMutation({
    mutationFn: ({ plan }: { plan: TransactionModel }) =>
      editTransaction({
        txId: plan.id,
        isPlanned: false,
        // A confirmed plan is money that already moved, so a still-future date comes back to now.
        ...(isFuture(new Date(plan.time)) ? { time: new Date().toISOString() } : {}),
      }),
    invalidateKeys: [[VUE_QUERY_GLOBAL_PREFIXES.transactionChange]],
    successKey: 'records.upcomingSection.confirmPlanSuccess',
    errorKey: 'records.upcomingSection.confirmPlanError',
  });
