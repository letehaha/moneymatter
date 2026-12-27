import { loadCalendarEvents } from '@/api/calendar';
import { loadSubscriptionOccurrences } from '@/api/subscriptions';
import { loadTransactions } from '@/api/transactions';
import type { RecordId, RecurringOccurrence, TransactionModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { mount } from '@vue/test-utils';
import { parseISO, startOfDay } from 'date-fns';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, ref } from 'vue';

import { useCalendarFeed } from './use-calendar-feed';

vi.mock('@/api/calendar', () => ({
  loadBalanceForecast: vi.fn(),
  loadCalendarEvents: vi.fn(),
  loadLowBalanceForecast: vi.fn(),
}));
vi.mock('@/api/subscriptions', () => ({
  loadSubscriptionOccurrences: vi.fn(),
  loadSubscriptions: vi.fn(),
  resetSubscriptionLogo: vi.fn(),
}));
vi.mock('@/api/transactions', () => ({ loadTransactions: vi.fn() }));

const TODAY = '2026-12-21';
/** First grid days of the anchor's month and of the months around it, with weeks starting on Monday. */
const SEPTEMBER = '2026-08-31';
const NOVEMBER = '2026-10-26';
const DECEMBER = '2026-11-30';
const JANUARY = '2026-12-28';

const tx = ({ id }: { id: string }) => ({ id }) as unknown as TransactionModel;
const isRange = ({ from, fromKey }: { from?: string; fromKey: string }) =>
  from === startOfDay(parseISO(fromKey)).toISOString();

const mountFeed = () => {
  let result!: ReturnType<typeof useCalendarFeed>;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(
    defineComponent({
      setup() {
        result = useCalendarFeed({
          anchorKey: ref(TODAY),
          todayKey: ref(TODAY),
          scopeAccountIds: ref(['a1' as RecordId]),
          weekStartsOn: ref(1 as const),
          enabled: ref(true),
        });
        return () => null;
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return result;
};

const expectLoaded = ({
  feed,
  fromKey,
  toKey = '2027-01-03',
}: {
  feed: ReturnType<typeof useCalendarFeed>;
  fromKey: string;
  toKey?: string;
}) =>
  vi.waitFor(() => {
    expect(feed.loadedFromKey.value).toBe(fromKey);
    expect(feed.loadedToKey.value).toBe(toKey);
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadTransactions).mockResolvedValue([]);
  vi.mocked(loadSubscriptionOccurrences).mockResolvedValue([]);
  vi.mocked(loadCalendarEvents).mockResolvedValue({ events: [] });
});

describe('useCalendarFeed', () => {
  it('loads past months without occurrences and lists rows of overlapping months once', async () => {
    // Every month returns the same row, plus one of its own.
    vi.mocked(loadTransactions).mockImplementation(async ({ from }) => [tx({ id: 'shared' }), tx({ id: from! })]);
    const occurrences = [
      { subscriptionId: 's1', dueDate: '2027-01-01' },
      { subscriptionId: null, loanId: 'l1', dueDate: '2027-01-01' },
      { subscriptionId: null, loanId: 'l2', dueDate: '2027-01-01' },
    ] as RecurringOccurrence[];
    vi.mocked(loadSubscriptionOccurrences).mockResolvedValue(occurrences);

    const feed = mountFeed();
    await expectLoaded({ feed, fromKey: SEPTEMBER });

    expect(loadSubscriptionOccurrences).toHaveBeenCalledTimes(1);
    expect(feed.transactions.value).toHaveLength(5);
    expect(feed.isTruncated.value).toBe(false);

    expect(feed.loadMore()).toBe(true);
    await expectLoaded({ feed, fromKey: SEPTEMBER, toKey: '2027-01-31' });
    expect(feed.transactions.value).toHaveLength(6);
    expect(loadSubscriptionOccurrences).toHaveBeenCalledTimes(2);
    expect(feed.occurrences.value).toEqual(occurrences);
  });

  it('refuses to add months while the last ones are loading', async () => {
    const feed = mountFeed();
    expect(feed.loadMore()).toBe(false);
    expect(feed.loadEarlier()).toBe(false);
    await expectLoaded({ feed, fromKey: SEPTEMBER });

    expect(feed.loadMore()).toBe(true);
    expect(feed.loadMore()).toBe(false);
    await expectLoaded({ feed, fromKey: SEPTEMBER, toKey: '2027-01-31' });

    expect(feed.loadEarlier()).toBe(true);
    expect(feed.loadEarlier()).toBe(false);
    await expectLoaded({ feed, fromKey: '2026-06-01', toKey: '2027-01-31' });
  });

  it('loads without the events when they fail, and keeps the months while they are retried', async () => {
    vi.mocked(loadCalendarEvents).mockRejectedValue(new Error('events unavailable'));
    const feed = mountFeed();
    await expectLoaded({ feed, fromKey: SEPTEMBER });

    expect(feed.isError.value).toBe(false);
    expect(feed.isEarlierError.value).toBe(false);
    expect(feed.isSecondaryError.value).toBe(true);

    let resolveEvents!: () => void;
    const gate = new Promise<void>((resolve) => {
      resolveEvents = resolve;
    });
    vi.mocked(loadCalendarEvents).mockImplementation(() => gate.then(() => ({ events: [] })));
    const retried = feed.retry();
    await vi.waitFor(() => expect(feed.isSecondaryError.value).toBe(false));
    expect(feed.loadedFromKey.value).toBe(SEPTEMBER);
    expect(feed.loadedToKey.value).toBe('2027-01-03');

    resolveEvents();
    await retried;
    expect(feed.isSecondaryError.value).toBe(false);
  });

  it('reports failed transactions of the next and the earlier month, and retry loads them', async () => {
    let failing: string[] = [NOVEMBER];
    vi.mocked(loadTransactions).mockImplementation(async ({ from }) => {
      if (failing.some((fromKey) => isRange({ from, fromKey }))) throw new Error('transactions unavailable');
      return [];
    });
    const feed = mountFeed();
    await vi.waitFor(() => expect(feed.isEarlierError.value).toBe(true));
    expect(feed.loadedFromKey.value).toBe(DECEMBER);
    expect(feed.isError.value).toBe(false);
    expect(feed.isSecondaryError.value).toBe(false);

    failing = [JANUARY];
    await feed.retry();
    await expectLoaded({ feed, fromKey: SEPTEMBER });
    expect(feed.isEarlierError.value).toBe(false);

    expect(feed.loadMore()).toBe(true);
    await vi.waitFor(() => expect(feed.isError.value).toBe(true));
    expect(feed.isLoadingMore.value).toBe(false);

    failing = [];
    await feed.retry();
    await expectLoaded({ feed, fromKey: SEPTEMBER, toKey: '2027-01-31' });
    expect(feed.isError.value).toBe(false);
  });
});
