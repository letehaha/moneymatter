import { loadBalanceForecast, loadCalendarEvents, loadLowBalanceForecast } from '@/api/calendar';
import { loadSubscriptionOccurrences } from '@/api/subscriptions';
import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { useSubscriptionsList } from '@/composable/data-queries/subscriptions';
import {
  type CalendarEventsResponse,
  PLANNED_MATCH_WINDOW_DAYS,
  type RecordId,
  SORT_DIRECTIONS,
  type SubscriptionOccurrence,
  TRANSACTION_SORT_FIELD,
  type TransactionModel,
} from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { endOfDay, parseISO, startOfDay, subDays } from 'date-fns';
import { type Ref, computed } from 'vue';

const PAGE_SIZE = 1000;
const MAX_PAGES = 10;
const STALE_TIME_MS = 60_000;

export const useActiveSubscriptions = () =>
  useSubscriptionsList({ filter: { isActive: true }, staleTime: STALE_TIME_MS });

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

interface DayRange {
  /** `yyyy-MM-dd` bounds, inclusive. */
  fromKey: string;
  toKey: string;
}

export const calendarTransactionsQuery = ({ fromKey, toKey, accountIds }: DayRange & { accountIds: RecordId[] }) => ({
  queryKey: [...VUE_QUERY_CACHE_KEYS.calendarTransactions, { from: fromKey, to: toKey, accountIds }],
  queryFn: () =>
    loadAllTransactions({
      from: startOfDay(parseISO(fromKey)).toISOString(),
      to: endOfDay(parseISO(toKey)).toISOString(),
      accountIds,
      includeTransferTarget: true,
    }),
  staleTime: STALE_TIME_MS,
});

/** Occurrences are projected from today on, so a range wholly in the past has none to load. */
export const calendarOccurrencesQuery = ({ fromKey, toKey, todayKey }: DayRange & { todayKey: string }) => {
  const from = fromKey > todayKey ? fromKey : todayKey;
  return {
    isInRange: from <= toKey,
    queryKey: [...VUE_QUERY_CACHE_KEYS.calendarOccurrences, { from, to: toKey }],
    queryFn: () => loadSubscriptionOccurrences({ from: parseISO(from), to: parseISO(toKey), excludePlanned: false }),
    staleTime: STALE_TIME_MS,
  };
};

export const calendarEventsQuery = ({ fromKey, toKey }: DayRange) => ({
  queryKey: [...VUE_QUERY_CACHE_KEYS.calendarEvents, { from: fromKey, to: toKey }],
  queryFn: () => loadCalendarEvents({ from: fromKey, to: toKey }),
});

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

  const transactionsQuery = useQuery(() => ({
    ...calendarTransactionsQuery({ fromKey: fromKey.value, toKey: toKey.value, accountIds: scopeAccountIds.value }),
    enabled: hasScope.value,
    placeholderData: (previous: { rows: TransactionModel[]; isTruncated: boolean } | undefined) => previous,
  }));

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

  const occurrencesOptions = computed(() =>
    calendarOccurrencesQuery({ fromKey: fromKey.value, toKey: toKey.value, todayKey: todayKey.value }),
  );
  const isOccurrencesEnabled = computed(() => enabled.value && occurrencesOptions.value.isInRange);
  const occurrencesQuery = useQuery(() => ({
    ...occurrencesOptions.value,
    enabled: isOccurrencesEnabled.value,
    placeholderData: (previous: SubscriptionOccurrence[] | undefined) => previous,
  }));

  const todayOccurrencesQuery = useQuery(() => ({
    queryKey: [...VUE_QUERY_CACHE_KEYS.calendarOccurrences, { today: todayKey.value, ignoreExpiredPlans: true }],
    queryFn: () => {
      const today = parseISO(todayKey.value);
      return loadSubscriptionOccurrences({ from: today, to: today, excludePlanned: false, ignoreExpiredPlans: true });
    },
    staleTime: STALE_TIME_MS,
    enabled: enabled.value,
  }));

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

  const eventsQuery = useQuery(() => ({
    ...calendarEventsQuery({ fromKey: fromKey.value, toKey: toKey.value }),
    enabled: enabled.value,
    placeholderData: (previous: CalendarEventsResponse | undefined) => previous,
  }));

  const balanceByDay = computed(
    () => new Map((forecastQuery.data.value?.days ?? []).map((day) => [day.date, day.balance])),
  );

  const secondaryQueries = [
    occurrencesQuery,
    todayOccurrencesQuery,
    overduePlansQuery,
    lowBalanceQuery,
    subscriptionsQuery,
    eventsQuery,
    forecastQuery,
  ];
  const failedSecondaryQueries = () => [
    ...secondaryQueries.filter((query) => query.isError.value),
    ...(transactionsQuery.isRefetchError.value ? [transactionsQuery] : []),
  ];

  return {
    transactions: computed(() => transactionsQuery.data.value?.rows ?? []),
    isTransactionsTruncated: computed(() => transactionsQuery.data.value?.isTruncated ?? false),
    overduePlans: computed(() => overduePlansQuery.data.value ?? []),
    occurrences: computed(() => (isOccurrencesEnabled.value ? (occurrencesQuery.data.value ?? []) : [])),
    todayOccurrences: computed(() => todayOccurrencesQuery.data.value ?? null),
    subscriptions: subscriptionsQuery.list,
    balanceByDay,
    excludedAccountIds: computed(() => forecastQuery.data.value?.excludedAccountIds ?? []),
    lowBalanceEntries: computed(() => lowBalanceQuery.data.value ?? []),
    events: computed(() => eventsQuery.data.value?.events ?? []),
    isItemsLoading: computed(
      () =>
        !enabled.value ||
        (hasScope.value &&
          (isPendingOrPlaceholder({ query: transactionsQuery }) || overduePlansQuery.isPending.value)) ||
        isPendingOrPlaceholder({ query: subscriptionsQuery }) ||
        (isOccurrencesEnabled.value && isPendingOrPlaceholder({ query: occurrencesQuery })) ||
        todayOccurrencesQuery.isPending.value,
    ),
    isBalanceLoading: computed(
      () => !enabled.value || (hasScope.value && isPendingOrPlaceholder({ query: forecastQuery })),
    ),
    isEventsLoading: computed(() => isPendingOrPlaceholder({ query: eventsQuery })),
    /** The transactions failed and there are none to show. */
    isError: transactionsQuery.isLoadingError,
    refetch: () => transactionsQuery.refetch(),
    /** Something else failed, or the transactions on screen couldn't refresh. */
    isSecondaryError: computed(() => failedSecondaryQueries().length > 0),
    refetchSecondary: () => Promise.all(failedSecondaryQueries().map((query) => query.refetch())),
  };
};
