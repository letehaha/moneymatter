import { loadBalanceForecast, loadLowBalanceForecast } from '@/api/calendar';
import { loadSubscriptionOccurrences } from '@/api/subscriptions';
import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { useSubscriptionsList } from '@/composable/data-queries/subscriptions';
import {
  PLANNED_MATCH_WINDOW_DAYS,
  type RecordId,
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  TransactionModel,
} from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { endOfDay, parseISO, startOfDay, subDays } from 'date-fns';
import { type Ref, computed } from 'vue';

const PAGE_SIZE = 1000;
const MAX_PAGES = 10;

export const useActiveSubscriptions = () => useSubscriptionsList({ filter: { isActive: true }, staleTime: 60_000 });

const isPendingOrPlaceholder = ({
  query,
}: {
  query: { isPending: Readonly<Ref<boolean>>; isPlaceholderData: Readonly<Ref<boolean>> };
}) => query.isPending.value || query.isPlaceholderData.value;

const loadAllTransactions = async (
  params: Omit<Parameters<typeof loadTransactions>[0], 'limit' | 'offset' | 'sortBy' | 'order'>,
): Promise<{ rows: TransactionModel[]; isTruncated: boolean }> => {
  const rows: TransactionModel[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const batch = await loadTransactions({
      ...params,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
      sortBy: TRANSACTION_SORT_FIELD.time,
      order: SORT_DIRECTIONS.asc,
    });
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return { rows, isTruncated: false };
  }
  return { rows, isTruncated: true };
};

export const useCalendarData = ({
  fromKey,
  toKey,
  todayKey,
  scopeAccountIds,
  selectedAccountIds,
  enabled,
}: {
  /** `yyyy-MM-dd` bounds of the visible grid, inclusive. */
  fromKey: Ref<string>;
  toKey: Ref<string>;
  todayKey: Ref<string>;
  /** Explicit ids, so an empty selection still means cash accounts only. */
  scopeAccountIds: Ref<RecordId[]>;
  /** What the user picked; empty lets the forecast endpoint use every cash account. */
  selectedAccountIds: Ref<RecordId[]>;
  enabled: Ref<boolean>;
}) => {
  const hasScope = computed(() => enabled.value && scopeAccountIds.value.length > 0);

  const transactionsQuery = useQuery({
    queryKey: computed(() => [
      ...VUE_QUERY_CACHE_KEYS.calendarTransactions,
      { from: fromKey.value, to: toKey.value, accountIds: scopeAccountIds.value },
    ]),
    queryFn: () =>
      loadAllTransactions({
        from: startOfDay(parseISO(fromKey.value)).toISOString(),
        to: endOfDay(parseISO(toKey.value)).toISOString(),
        accountIds: scopeAccountIds.value,
      }),
    enabled: hasScope,
    placeholderData: (previous) => previous,
  });

  const overduePlansQuery = useQuery({
    queryKey: computed(() => [
      ...VUE_QUERY_CACHE_KEYS.calendarOverduePlans,
      { today: todayKey.value, accountIds: scopeAccountIds.value },
    ]),
    queryFn: () => {
      const today = parseISO(todayKey.value);
      return loadTransactions({
        isPlanned: true,
        from: startOfDay(subDays(today, PLANNED_MATCH_WINDOW_DAYS + 1)).toISOString(),
        to: endOfDay(subDays(today, 1)).toISOString(),
        accountIds: scopeAccountIds.value,
        limit: PAGE_SIZE,
      });
    },
    enabled: hasScope,
  });

  const occurrencesFromKey = computed(() => (fromKey.value > todayKey.value ? fromKey.value : todayKey.value));
  const isOccurrencesEnabled = computed(() => enabled.value && occurrencesFromKey.value <= toKey.value);
  const occurrencesQuery = useQuery({
    queryKey: computed(() => [
      ...VUE_QUERY_CACHE_KEYS.calendarOccurrences,
      { from: occurrencesFromKey.value, to: toKey.value },
    ]),
    queryFn: () =>
      loadSubscriptionOccurrences({
        from: parseISO(occurrencesFromKey.value),
        to: parseISO(toKey.value),
        excludePlanned: false,
      }),
    enabled: isOccurrencesEnabled,
    placeholderData: (previous) => previous,
  });

  const todayOccurrencesQuery = useQuery({
    queryKey: computed(() => [
      ...VUE_QUERY_CACHE_KEYS.calendarOccurrences,
      { from: todayKey.value, to: todayKey.value },
    ]),
    queryFn: () =>
      loadSubscriptionOccurrences({
        from: parseISO(todayKey.value),
        to: parseISO(todayKey.value),
        excludePlanned: false,
      }),
    enabled,
  });

  const subscriptionsQuery = useActiveSubscriptions();

  const forecastQuery = useQuery({
    queryKey: computed(() => [
      ...VUE_QUERY_CACHE_KEYS.calendarBalanceForecast,
      { from: fromKey.value, to: toKey.value, accountIds: selectedAccountIds.value },
    ]),
    queryFn: () => loadBalanceForecast({ accountIds: selectedAccountIds.value, from: fromKey.value, to: toKey.value }),
    enabled: hasScope,
    placeholderData: (previous) => previous,
  });

  const lowBalanceQuery = useQuery({
    queryKey: VUE_QUERY_CACHE_KEYS.lowBalanceForecast,
    queryFn: loadLowBalanceForecast,
    enabled,
  });

  const balanceByDay = computed(
    () => new Map((forecastQuery.data.value?.days ?? []).map((day) => [day.date, day.balance])),
  );

  const secondaryQueries = [
    occurrencesQuery,
    todayOccurrencesQuery,
    overduePlansQuery,
    lowBalanceQuery,
    subscriptionsQuery,
  ];

  return {
    transactions: computed(() => transactionsQuery.data.value?.rows ?? []),
    isTransactionsTruncated: computed(() => transactionsQuery.data.value?.isTruncated ?? false),
    overduePlans: computed(() => overduePlansQuery.data.value ?? []),
    occurrences: computed(() => (isOccurrencesEnabled.value ? (occurrencesQuery.data.value ?? []) : [])),
    todayOccurrences: computed(() => todayOccurrencesQuery.data.value ?? null),
    subscriptions: subscriptionsQuery.list,
    balanceByDay,
    balanceCurrencyCode: computed(() => forecastQuery.data.value?.currencyCode ?? null),
    excludedAccountIds: computed(() => forecastQuery.data.value?.excludedAccountIds ?? []),
    lowBalanceEntries: computed(() => lowBalanceQuery.data.value ?? []),
    isItemsLoading: computed(
      () =>
        !enabled.value ||
        (hasScope.value && isPendingOrPlaceholder({ query: transactionsQuery })) ||
        isPendingOrPlaceholder({ query: subscriptionsQuery }) ||
        (isOccurrencesEnabled.value && isPendingOrPlaceholder({ query: occurrencesQuery })) ||
        todayOccurrencesQuery.isPending.value,
    ),
    isBalanceLoading: computed(
      () => !enabled.value || (hasScope.value && isPendingOrPlaceholder({ query: forecastQuery })),
    ),
    isError: computed(() => transactionsQuery.isError.value || forecastQuery.isError.value),
    refetch: () => Promise.all([transactionsQuery.refetch(), forecastQuery.refetch()]),
    isSecondaryError: computed(() => secondaryQueries.some((query) => query.isError.value)),
    refetchSecondary: () =>
      Promise.all(secondaryQueries.filter((query) => query.isError.value).map((query) => query.refetch())),
  };
};
