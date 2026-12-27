import type { CalendarEvent, RecordId, RecurringOccurrence, TransactionModel } from '@bt/shared/types';
import { useQueries } from '@tanstack/vue-query';
import type { Day } from 'date-fns';
import { type Ref, computed, ref } from 'vue';

import { eventKey } from './calendar-events';
import { buildFeedRanges, getLoadedWindow } from './calendar-feed';
import { lastNavigableDayKey } from './calendar-navigation';
import { calendarEventsQuery, calendarOccurrencesQuery, calendarTransactionsQuery } from './use-calendar-data';

/** Months fetched before the anchor up front and on each `loadEarlier`, so a fast scroll up rarely outruns them. */
const EARLIER_MONTHS_STEP = 3;

const dedupe = <T>({ lists, keyOf }: { lists: T[][]; keyOf: (item: T) => string }): T[] => [
  ...new Map(lists.flat().map((item) => [keyOf(item), item])).values(),
];

/**
 * The data of a feed around `anchorKey`: `loadMore` adds one month after it, `loadEarlier` `EARLIER_MONTHS_STEP` before it.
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
  const grown = ref({ anchorKey: anchorKey.value, monthsBefore: EARLIER_MONTHS_STEP, monthCount: 1 });
  const isSameAnchor = computed(() => grown.value.anchorKey === anchorKey.value);
  const monthsBefore = computed(() => (isSameAnchor.value ? grown.value.monthsBefore : EARLIER_MONTHS_STEP));
  const monthCount = computed(() => (isSameAnchor.value ? grown.value.monthCount : 1));

  const ranges = computed(() =>
    buildFeedRanges({
      anchorKey: anchorKey.value,
      monthsBefore: monthsBefore.value,
      monthCount: monthCount.value,
      weekStartsOn: weekStartsOn.value,
    }),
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
      occurrenceOptions.value.map(({ isInRange, ...options }) => ({
        ...options,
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

  // `isFetched` stays true while a failed query is retried, so a retry never unloads a month already on screen.
  // A range just added has no results until `useQueries` picks it up.
  const isRangeLoaded = ({ index }: { index: number }) => {
    const transactions = transactionQueries.value[index];
    const occurrences = occurrenceQueries.value[index];
    const events = eventQueries.value[index];
    if (!enabled.value || !transactions || !occurrences || !events) return false;
    return (
      (!hasScope.value || transactions.data !== undefined) &&
      (!occurrenceOptions.value[index]?.isInRange || occurrences.isFetched) &&
      events.isFetched
    );
  };
  const isRangeError = ({ index }: { index: number }) => !!transactionQueries.value[index]?.isLoadingError;

  const loadedWindow = computed(() =>
    getLoadedWindow({
      loaded: ranges.value.map((_, index) => isRangeLoaded({ index })),
      anchorIndex: monthsBefore.value,
    }),
  );
  const loadedStart = computed(() => loadedWindow.value.start);
  const loadedEnd = computed(() => loadedWindow.value.end);
  const isAnchorLoaded = computed(() => loadedEnd.value > monthsBefore.value);
  const pick = <T>({ results }: { results: { data?: T }[] }) =>
    results.slice(loadedStart.value, loadedEnd.value).map((result) => result.data);

  const isError = computed(() => loadedEnd.value < ranges.value.length && isRangeError({ index: loadedEnd.value }));
  const isEarlierError = computed(
    () => isAnchorLoaded.value && loadedStart.value > 0 && isRangeError({ index: loadedStart.value - 1 }),
  );
  const hasMore = computed(() => ranges.value.at(-1)!.monthEndKey < lastNavigableDayKey({ todayKey: todayKey.value }));

  return {
    /** `yyyy-MM-dd` up to which every day's data is in; null until the first month loads. */
    loadedToKey: computed(() => (isAnchorLoaded.value ? ranges.value[loadedEnd.value - 1]!.toKey : null)),
    /** `yyyy-MM-dd` from which every day's data is in, once the anchor's month loads. */
    loadedFromKey: computed(() => ranges.value[loadedStart.value]!.fromKey),
    transactions: computed(() =>
      dedupe<TransactionModel>({
        lists: pick({ results: transactionQueries.value }).map((data) => data?.rows ?? []),
        keyOf: (transaction) => transaction.id,
      }),
    ),
    occurrences: computed(() =>
      dedupe<RecurringOccurrence>({
        lists: pick({ results: occurrenceQueries.value }).map((data) => data ?? []),
        keyOf: (occurrence) => `${occurrence.subscriptionId ?? occurrence.loanId}-${occurrence.dueDate}`,
      }),
    ),
    events: computed(() =>
      dedupe<CalendarEvent>({
        lists: pick({ results: eventQueries.value }).map((data) => data?.events ?? []),
        keyOf: (event) => eventKey({ event }),
      }),
    ),
    /** A loaded month has more transactions than one load fetches. */
    isTruncated: computed(() => pick({ results: transactionQueries.value }).some((data) => data?.isTruncated)),
    hasMore,
    isLoadingMore: computed(() => loadedEnd.value < ranges.value.length && !isError.value),
    isError,
    isLoadingEarlier: computed(() => isAnchorLoaded.value && loadedStart.value > 0 && !isEarlierError.value),
    isEarlierError,
    /** Something in the loaded months failed to load or refresh. */
    isSecondaryError: computed(() =>
      ranges.value
        .slice(loadedStart.value, loadedEnd.value)
        .some((_, offset) => rangeQueries({ index: loadedStart.value + offset }).some((query) => query.isError)),
    ),
    retry: () =>
      Promise.all(
        ranges.value
          .flatMap((_, index) => rangeQueries({ index }))
          .filter((query) => query.isError)
          .map((query) => query.refetch()),
      ),
    /** Returns whether a month was added: not while one is still loading or past the limit. */
    loadMore: () => {
      if (!hasMore.value || loadedEnd.value < ranges.value.length) return false;
      grown.value = { anchorKey: anchorKey.value, monthsBefore: monthsBefore.value, monthCount: monthCount.value + 1 };
      return true;
    },
    /** Returns whether months were added: not while earlier ones are still loading. */
    loadEarlier: () => {
      if (!isAnchorLoaded.value || loadedStart.value > 0) return false;
      grown.value = {
        anchorKey: anchorKey.value,
        monthsBefore: monthsBefore.value + EARLIER_MONTHS_STEP,
        monthCount: monthCount.value,
      };
      return true;
    },
  };
};
