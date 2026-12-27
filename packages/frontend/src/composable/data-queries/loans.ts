import {
  createLoan,
  deleteLoan,
  getLoanById,
  getLoanPaymentSplits,
  getLoans,
  linkLoanPayments,
  unlinkLoanPayment,
  updateLoan,
} from '@/api/loans';
import { loadSubscriptionOccurrences } from '@/api/subscriptions';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { toDayKey } from '@/common/utils/date';
import type { LoanOccurrence } from '@bt/shared/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { useNow } from '@vueuse/core';
import { addDays, parseISO } from 'date-fns';
import { keyBy } from 'lodash-es';
import { type MaybeRef, type MaybeRefOrGetter, computed, toValue, unref } from 'vue';

import { isSubscriptionChangeQuery } from './subscriptions';

export const useLoans = (queryOptions = {}) => {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryFn: getLoans,
    queryKey: VUE_QUERY_CACHE_KEYS.loansList,
    staleTime: 1000 * 60 * 5,
    ...queryOptions,
  });

  return {
    ...query,
    invalidate: () => queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loansList }),
  };
};

/** Loans by account id, for views that only know a loan's id. */
export const useLoansById = (queryOptions = {}) => {
  const { data } = useLoans(queryOptions);
  return computed(() => keyBy(data.value ?? [], 'id'));
};

/** Covers the two next due dates of a monthly payment. */
const UPCOMING_PAYMENTS_DAYS = 62;

/** Projected loan payments from today on, in date order; ones already recorded are left out. */
export const useUpcomingLoanPayments = ({ enabled = true }: { enabled?: MaybeRefOrGetter<boolean> } = {}) => {
  const now = useNow({ interval: 60_000 });
  const todayKey = computed(() => toDayKey({ date: now.value }));
  const query = useQuery({
    queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.loansUpcomingPayments, todayKey.value]),
    queryFn: async () => {
      const today = parseISO(todayKey.value);
      const occurrences = await loadSubscriptionOccurrences({
        from: today,
        to: addDays(today, UPCOMING_PAYMENTS_DAYS),
        excludePlanned: true,
      });
      return occurrences.filter((occurrence): occurrence is LoanOccurrence => occurrence.subscriptionId === null);
    },
    staleTime: 60_000,
    // Midnight changes the key; the last payments stay up until the new day's load.
    placeholderData: (previous) => previous,
    enabled: computed(() => toValue(enabled)),
  });
  return { ...query, list: computed(() => query.data.value ?? []) };
};

/** The recurring payment views project loan payments too. */
const invalidateRecurringViews = ({ queryClient }: { queryClient: ReturnType<typeof useQueryClient> }) => {
  queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.subscriptionsSummary });
  queryClient.invalidateQueries({ predicate: isSubscriptionChangeQuery });
};

// A loan IS an Accounts row — mutations must also bust the global accounts cache,
// or pickers (tx destination, sidebar) won't see the change.
const invalidateAccountsCache = (queryClient: ReturnType<typeof useQueryClient>) => {
  queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.allAccounts });
};

export const useCreateLoan = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createLoan,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loansList });
      invalidateAccountsCache(queryClient);
      invalidateRecurringViews({ queryClient });
    },
  });
};

export const useUpdateLoan = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: updateLoan,
    // Start date and balance edits change the loan's past balances, so every chart keyed under the
    // transactionChange prefix has to refetch.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });
    },
  });
};

export const useDeleteLoan = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteLoan,
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loansList });
      queryClient.removeQueries({ queryKey: [...VUE_QUERY_CACHE_KEYS.loanDetail, variables.id] });
      invalidateAccountsCache(queryClient);
      invalidateRecurringViews({ queryClient });
    },
  });
};

export const useLinkLoanPayments = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: linkLoanPayments,
    // Linking rewrites transactions and recomputes balance/projection; the
    // transactionChange prefix fans out to loan detail, payment lists, records, and accounts cache.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });
    },
  });
};

export const useUnlinkLoanPayment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: unlinkLoanPayment,
    // Unlinking deletes the loan-side leg and restores the expense; the
    // transactionChange prefix fans out to loan detail, payment lists, records, and accounts cache.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });
    },
  });
};

export const useLoanPaymentSplits = ({ loanId }: { loanId: MaybeRef<string> }) =>
  useQuery({
    queryFn: () => getLoanPaymentSplits({ id: unref(loanId) }),
    queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.loanPaymentSplits, unref(loanId)] as const),
    staleTime: 1000 * 60 * 5,
    enabled: computed(() => Boolean(unref(loanId))),
  });

export const useLoanById = ({ id }: { id: MaybeRef<string> }) => {
  const queryClient = useQueryClient();

  const queryKey = computed(() => [...VUE_QUERY_CACHE_KEYS.loanDetail, unref(id)] as const);

  const query = useQuery({
    queryFn: () => getLoanById({ id: unref(id) }),
    queryKey,
    staleTime: 1000 * 60 * 5,
    enabled: computed(() => Boolean(unref(id))),
  });

  return {
    ...query,
    invalidate: () => queryClient.invalidateQueries({ queryKey: queryKey.value }),
  };
};
