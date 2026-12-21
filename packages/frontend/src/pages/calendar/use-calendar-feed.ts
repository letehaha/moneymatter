import type { CalendarEvent, RecordId, SubscriptionOccurrence, TransactionModel } from '@bt/shared/types';
import { useQueries } from '@tanstack/vue-query';
import { type Day, addMonths, endOfMonth, parseISO } from 'date-fns';
import { type Ref, computed, ref } from 'vue';

import { eventKey } from './calendar-events';
import { buildFeedRanges } from './calendar-feed';
import { toDayKey } from './calendar-items';
import { MONTHS_AHEAD_LIMIT } from './calendar-navigation';
import { calendarEventsQuery, calendarOccurrencesQuery, calendarTransactionsQuery } from './use-calendar-data';

const dedupe = <T>({ lists, keyOf }: { lists: T[][]; keyOf: (item: T) => string }): T[] => [
  ...new Map(lists.flat().map((item) => [keyOf(item), item])).values(),
];

/**
 * The data of a feed that starts on `anchorKey` and grows by one month each time `loadMore` runs.
 * Each month loads its grid range with the grid's own queries, so the two share the cache.
 */
export const useCalendarFeed = ({
  anchorKey,
  todayKey,
  scopeAccountIds,
  weekStartsOn,
  enabled,
}: {
  anchorKey: Ref<string>;
  todayKey: Ref<string>;
  scopeAccountIds: Ref<RecordId[]>;
  weekStartsOn: Ref<Day>;
  enabled: Ref<boolean>;
}) => {
  const grown = ref({ anchorKey: anchorKey.value, monthCount: 1 });
  const monthCount = computed(() => (grown.value.anchorKey === anchorKey.value ? grown.value.monthCount : 1));

  const lastNavigableKey = computed(() =>
    toDayKey({ date: endOfMonth(addMonths(parseISO(todayKey.value), MONTHS_AHEAD_LIMIT)) }),
  );
  const ranges = computed(() =>
    buildFeedRanges({ anchorKey: anchorKey.value, monthCount: monthCount.value, weekStartsOn: weekStartsOn.value }),
  );
  const hasScope = computed(() => enabled.value && scopeAccountIds.value.length > 0);

  const transactionQueries = useQueries({
    queries: computed(() =>
      ranges.value.map(({ fromKey, toKey }) => ({
        ...calendarTransactionsQuery({ fromKey, toKey, accountIds: scopeAccountIds.value }),
        enabled: hasScope.value,
      })),
    ),
  });
  const occurrenceOptions = computed(() =>
    ranges.value.map(({ fromKey, toKey }) => calendarOccurrencesQuery({ fromKey, toKey, todayKey: todayKey.value })),
  );
  const occurrenceQueries = useQueries({
    queries: computed(() =>
      occurrenceOptions.value.map(({ queryKey, queryFn, isInRange }) => ({
        queryKey,
        queryFn,
        enabled: enabled.value && isInRange,
      })),
    ),
  });
  const eventQueries = useQueries({
    queries: computed(() =>
      ranges.value.map(({ fromKey, toKey }) => ({
        ...calendarEventsQuery({ fromKey, toKey }),
        enabled: enabled.value,
      })),
    ),
  });

  const rangeQueries = ({ index }: { index: number }) =>
    [
      hasScope.value && transactionQueries.value[index],
      occurrenceOptions.value[index]?.isInRange && occurrenceQueries.value[index],
      eventQueries.value[index],
    ].filter((query) => !!query);

  /** Months load in order, so the feed only shows those whose earlier months are in too. */
  const loadedCount = computed(() => {
    const index = ranges.value.findIndex((_, rangeIndex) =>
      rangeQueries({ index: rangeIndex }).some((query) => query.data === undefined),
    );
    return index === -1 ? ranges.value.length : index;
  });
  const pick = <T>({ results }: { results: { data?: T }[] }) =>
    results.slice(0, loadedCount.value).map((result) => result.data);

  const isError = computed(
    () =>
      loadedCount.value < ranges.value.length &&
      rangeQueries({ index: loadedCount.value }).some((query) => query.isError),
  );
  const hasMore = computed(() => ranges.value.at(-1)!.monthEndKey < lastNavigableKey.value);

  return {
    /** `yyyy-MM-dd` up to which every day's data is in; null until the first month loads. */
    loadedToKey: computed(() => (loadedCount.value ? ranges.value[loadedCount.value - 1]!.toKey : null)),
    transactions: computed(() =>
      dedupe<TransactionModel>({
        lists: pick({ results: transactionQueries.value }).map((data) => data?.rows ?? []),
        keyOf: (transaction) => transaction.id,
      }),
    ),
    occurrences: computed(() =>
      dedupe<SubscriptionOccurrence>({
        lists: pick({ results: occurrenceQueries.value }).map((data) => data ?? []),
        keyOf: (occurrence) => `${occurrence.subscriptionId}-${occurrence.dueDate}`,
      }),
    ),
    events: computed(() =>
      dedupe<CalendarEvent>({
        lists: pick({ results: eventQueries.value }).map((data) => data?.events ?? []),
        keyOf: (event) => eventKey({ event }),
      }),
    ),
    hasMore,
    isLoadingMore: computed(() => loadedCount.value < ranges.value.length && !isError.value),
    isError,
    retry: () =>
      Promise.all(
        rangeQueries({ index: loadedCount.value })
          .filter((query) => query.isError)
          .map((query) => query.refetch()),
      ),
    loadMore: () => {
      if (hasMore.value && loadedCount.value === ranges.value.length) {
        grown.value = { anchorKey: anchorKey.value, monthCount: monthCount.value + 1 };
      }
    },
  };
};
