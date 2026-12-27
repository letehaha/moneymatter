import { loadBalanceForecast, loadCalendarEvents, loadLowBalanceForecast } from '@/api/calendar';
import { loadSubscriptionOccurrences, loadSubscriptions } from '@/api/subscriptions';
import { loadTransactions } from '@/api/transactions';
import type { RecordId, TransactionModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { mount } from '@vue/test-utils';
import { endOfDay, parseISO, startOfDay } from 'date-fns';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, ref } from 'vue';

import { calendarOccurrencesQuery, calendarTransactionsQuery, useCalendarData } from './use-calendar-data';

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

const A1 = 'a1' as RecordId;
const FROM = '2026-11-30';
const TO = '2027-01-03';
const TODAY = '2026-12-22';

const rows = ({ count }: { count: number }) =>
  Array.from({ length: count }, (_, index) => ({ id: `tx-${index}` }) as unknown as TransactionModel);

const mountData = () => {
  let result!: ReturnType<typeof useCalendarData>;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mount(
    defineComponent({
      setup() {
        result = useCalendarData({
          fromKey: ref(FROM),
          toKey: ref(TO),
          todayKey: ref(TODAY),
          scopeAccountIds: ref([A1]),
          selectedAccountIds: ref([]),
          enabled: ref(true),
        });
        return () => null;
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  return result;
};

/** The visible range's load; the overdue-plans query calls the same endpoint with `isPlanned`. */
const failVisibleTransactions = () =>
  vi
    .mocked(loadTransactions)
    .mockImplementation(async ({ isPlanned }) =>
      isPlanned ? [] : Promise.reject(new Error('transactions unavailable')),
    );

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadTransactions).mockImplementation(async ({ isPlanned }) => (isPlanned ? [] : rows({ count: 1 })));
  vi.mocked(loadSubscriptions).mockResolvedValue([]);
  vi.mocked(loadSubscriptionOccurrences).mockResolvedValue([]);
  vi.mocked(loadLowBalanceForecast).mockResolvedValue([]);
  vi.mocked(loadCalendarEvents).mockResolvedValue({ events: [] });
  vi.mocked(loadBalanceForecast).mockResolvedValue({ currencyCode: 'USD', days: [], excludedAccountIds: [] });
});

describe('calendarTransactionsQuery', () => {
  const load = () => calendarTransactionsQuery({ fromKey: FROM, toKey: TO, accountIds: [A1] }).queryFn();

  it('pages until a short page, over whole days', async () => {
    vi.mocked(loadTransactions)
      .mockResolvedValueOnce(rows({ count: 1000 }))
      .mockResolvedValueOnce(rows({ count: 3 }));

    const { rows: loaded, isTruncated } = await load();

    expect(loaded).toHaveLength(1003);
    expect(isTruncated).toBe(false);
    const calls = vi.mocked(loadTransactions).mock.calls.map(([params]) => params);
    expect(calls.map(({ offset }) => offset)).toEqual([0, 1000]);
    for (const { from, to, includeTransferTarget } of calls) {
      expect(includeTransferTarget).toBe(true);
      expect(from).toBe(startOfDay(parseISO(FROM)).toISOString());
      expect(to).toBe(endOfDay(parseISO(TO)).toISOString());
    }
  });

  it('stops after 10 full pages and reports the rest as cut off', async () => {
    vi.mocked(loadTransactions).mockResolvedValue(rows({ count: 1000 }));

    const { rows: loaded, isTruncated } = await load();

    expect(loadTransactions).toHaveBeenCalledTimes(10);
    expect(loaded).toHaveLength(10_000);
    expect(isTruncated).toBe(true);
  });
});

describe('calendarOccurrencesQuery', () => {
  it('starts at today at the earliest and has nothing to load for a past range', async () => {
    expect(calendarOccurrencesQuery({ fromKey: '2026-11-01', toKey: '2026-12-21', todayKey: TODAY }).isInRange).toBe(
      false,
    );

    const endingToday = calendarOccurrencesQuery({ fromKey: '2026-11-01', toKey: TODAY, todayKey: TODAY });
    expect(endingToday.isInRange).toBe(true);
    await endingToday.queryFn();
    expect(loadSubscriptionOccurrences).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: parseISO(TODAY), to: parseISO(TODAY) }),
    );

    const future = calendarOccurrencesQuery({ fromKey: '2027-01-01', toKey: '2027-01-31', todayKey: TODAY });
    await future.queryFn();
    expect(loadSubscriptionOccurrences).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: parseISO('2027-01-01'), to: parseISO('2027-01-31') }),
    );
  });
});

describe('useCalendarData', () => {
  it('reports a forecast failure as secondary and refetches only what failed', async () => {
    vi.mocked(loadBalanceForecast).mockRejectedValue(new Error('forecast unavailable'));
    const data = mountData();

    await vi.waitFor(() => expect(data.isSecondaryError.value).toBe(true));
    await vi.waitFor(() => expect(data.isItemsLoading.value).toBe(false));
    expect(data.isError.value).toBe(false);
    expect(data.isBalanceLoading.value).toBe(false);
    expect(data.transactions.value).toHaveLength(1);

    vi.mocked(loadBalanceForecast).mockResolvedValue({
      currencyCode: 'USD',
      days: [{ date: TODAY, balance: 5 }],
      excludedAccountIds: [],
    });
    vi.mocked(loadTransactions).mockClear();
    await data.refetchSecondary();
    await vi.waitFor(() => expect(data.isSecondaryError.value).toBe(false));
    expect(data.balanceByDay.value.get(TODAY)).toBe(5);
    expect(loadTransactions).not.toHaveBeenCalled();
  });

  it('keeps the loaded transactions when a refetch fails and reports that as secondary', async () => {
    const data = mountData();
    await vi.waitFor(() => expect(data.transactions.value).toHaveLength(1));

    failVisibleTransactions();
    await data.refetch();
    await vi.waitFor(() => expect(data.isSecondaryError.value).toBe(true));
    expect(data.isError.value).toBe(false);
    expect(data.transactions.value).toHaveLength(1);

    vi.mocked(loadTransactions).mockResolvedValue(rows({ count: 2 }));
    await data.refetchSecondary();
    await vi.waitFor(() => expect(data.isSecondaryError.value).toBe(false));
    expect(data.transactions.value).toHaveLength(2);
  });

  it('is an error when the first load of transactions fails, until refetch succeeds', async () => {
    failVisibleTransactions();
    const data = mountData();
    await vi.waitFor(() => expect(data.isError.value).toBe(true));
    expect(data.isSecondaryError.value).toBe(false);

    vi.mocked(loadTransactions).mockResolvedValue(rows({ count: 1 }));
    await data.refetch();
    await vi.waitFor(() => expect(data.isError.value).toBe(false));
    expect(data.transactions.value).toHaveLength(1);
  });

  it('asks for today without the plans whose match window closed', async () => {
    mountData();
    await vi.waitFor(() =>
      expect(vi.mocked(loadSubscriptionOccurrences).mock.calls.map(([params]) => params)).toContainEqual({
        from: parseISO(TODAY),
        to: parseISO(TODAY),
        excludePlanned: false,
        ignoreExpiredPlans: true,
      }),
    );
  });

  it('keeps items loading until the overdue plans are in', async () => {
    let resolvePlans!: (plans: TransactionModel[]) => void;
    vi.mocked(loadTransactions).mockImplementation(({ isPlanned }) =>
      isPlanned
        ? new Promise((resolve) => {
            resolvePlans = resolve;
          })
        : Promise.resolve([]),
    );
    const data = mountData();
    await vi.waitFor(() => {
      expect(data.isEventsLoading.value).toBe(false);
      expect(data.isBalanceLoading.value).toBe(false);
      expect(data.todayOccurrences.value).toEqual([]);
    });
    expect(data.isItemsLoading.value).toBe(true);

    resolvePlans([]);
    await vi.waitFor(() => expect(data.isItemsLoading.value).toBe(false));
  });
});
