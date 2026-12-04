import { getAssetLinkedTotals } from '@/api/accounts';
import { loadTransactions } from '@/api/transactions';
import TransactionsList from '@/components/transactions-list/transactions-list.vue';
import { getPayPeriod } from '@/composable/use-period-navigation';
import PeriodSelector from '@/pages/analytics/subpages/cash-flow/components/period-selector.vue';
import { ACCOUNT_CATEGORIES, type AccountModel, type RecordId, type TransactionModel } from '@bt/shared/types';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin, onlineManager } from '@tanstack/vue-query';
import * as dataMocks from '@tests/mocks';
import { flushPromises, mount } from '@vue/test-utils';
import { endOfDay, endOfYear, startOfDay, startOfYear, subMonths } from 'date-fns';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { createI18n } from 'vue-i18n';

import LinkedTransactionsCard from './linked-transactions-card.vue';

vi.mock('@/api/transactions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/transactions')>()),
  loadTransactions: vi.fn(),
}));

vi.mock('@/api/accounts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/accounts')>()),
  getAssetLinkedTotals: vi.fn(),
}));

const isSentinelVisible = ref(false);
vi.mock('@vueuse/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vueuse/core')>()),
  useElementVisibility: () => isSentinelVisible,
}));

vi.mock('@/composable/data-queries/earliest-transaction-date', () => ({
  useEarliestTransactionDate: () => ({ earliestDate: { value: undefined } }),
}));

const PAGE_SIZE = 20;
const FLAT = {
  ...dataMocks.ACCOUNTS[0]!,
  id: 'flat' as RecordId,
  accountCategory: ACCOUNT_CATEGORIES.asset,
} as AccountModel;
const TOTALS = { currencyCode: 'USD', moneyIn: 500, moneyOut: -200, net: 300, notCounted: { count: 0, amount: 0 } };

const isoRange = ({ from, to }: { from: Date; to: Date }) => ({ from: from.toISOString(), to: to.toISOString() });
const last12Months = () => {
  const current = getPayPeriod({ date: new Date() });
  return isoRange({ from: subMonths(current.from, 11), to: current.to });
};

const rows = ({ count, from = 0 }: { count: number; from?: number }) =>
  Array.from({ length: count }, (_, index) => ({ id: `tx-${from + index}` }) as TransactionModel);

const mountCard = async () => {
  const wrapper = mount(LinkedTransactionsCard, {
    props: { account: FLAT },
    global: {
      plugins: [
        createTestingPinia({
          createSpy: vi.fn,
          initialState: {
            currencies: {
              currencies: dataMocks.USER_CURRENCIES,
              systemCurrencies: dataMocks.SYSTEM_CURRENCIES,
              baseCurrency: dataMocks.USER_BASE_CURRENCY,
            },
          },
        }),
        [VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }],
        createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } }),
      ],
      stubs: { TransactionsList: true, PeriodSelector: true },
    },
  });
  await flushPromises();
  return wrapper;
};

const sentinel = (wrapper: Awaited<ReturnType<typeof mountCard>>) =>
  wrapper.find('[data-testid="linked-transactions-sentinel"]');

describe('LinkedTransactionsCard', () => {
  beforeEach(() => {
    vi.mocked(loadTransactions).mockReset();
    vi.mocked(getAssetLinkedTotals).mockReset().mockResolvedValue(TOTALS);
    isSentinelVisible.value = false;
  });

  it('lists the transactions linked to the account', async () => {
    vi.mocked(loadTransactions).mockResolvedValue(rows({ count: 2 }));
    const wrapper = await mountCard();

    expect(loadTransactions).toHaveBeenCalledWith({
      linkedAssetId: 'flat',
      ...last12Months(),
      limit: PAGE_SIZE,
      offset: 0,
    });
    const list = wrapper.findComponent(TransactionsList);
    expect(list.props('transactions').map(({ id }) => id)).toEqual(['tx-0', 'tx-1']);
    expect(list.props('rawList')).toBe(true);
    expect(sentinel(wrapper).exists()).toBe(false);
  });

  it('shows the last 12 months by default and gives the picked period to the totals and the list', async () => {
    vi.mocked(loadTransactions).mockResolvedValue([]);
    vi.mocked(getAssetLinkedTotals).mockResolvedValue({ ...TOTALS, notCounted: { count: 2, amount: -40 } });
    const wrapper = await mountCard();

    expect(getAssetLinkedTotals).toHaveBeenCalledWith({ id: 'flat', ...last12Months() });
    const [moneyIn, moneyOut, net] = wrapper.findAll('dd').map((node) => node.text());
    expect(moneyIn).toMatch(/^\+\D*500/);
    expect(moneyOut).toMatch(/^−\D*200/);
    expect(net).toMatch(/^\+\D*300/);
    expect(wrapper.text()).toContain('pages.account.linkedTransactions.notCounted');

    const previousYear = { from: startOfYear(new Date(2025, 5, 1)), to: endOfYear(new Date(2025, 5, 1)) };
    wrapper.findComponent(PeriodSelector).vm.$emit('update:modelValue', previousYear);
    await flushPromises();

    expect(getAssetLinkedTotals).toHaveBeenLastCalledWith({ id: 'flat', ...isoRange(previousYear) });
    expect(loadTransactions).toHaveBeenLastCalledWith({
      linkedAssetId: 'flat',
      ...isoRange(previousYear),
      limit: PAGE_SIZE,
      offset: 0,
    });
  });

  it('covers the whole first and last day of a period handed over mid-day', async () => {
    vi.mocked(loadTransactions).mockResolvedValue([]);
    const wrapper = await mountCard();

    const from = new Date(2026, 2, 10, 23, 59);
    const to = new Date(2026, 3, 20, 0, 0);
    wrapper.findComponent(PeriodSelector).vm.$emit('update:modelValue', { from, to });
    await flushPromises();

    const wholeDays = isoRange({ from: startOfDay(from), to: endOfDay(to) });
    expect(getAssetLinkedTotals).toHaveBeenLastCalledWith({ id: 'flat', ...wholeDays });
    expect(loadTransactions).toHaveBeenLastCalledWith(expect.objectContaining(wholeDays));
  });

  it('offers the quick periods', async () => {
    vi.mocked(loadTransactions).mockResolvedValue([]);
    const wrapper = await mountCard();

    const presets = wrapper.findComponent(PeriodSelector).props('presets')!;
    expect(presets.map(({ label }) => label.split('.').pop())).toEqual([
      'currentMonth',
      'last12Months',
      'thisYear',
      'previousYear',
      'last5Years',
      'allTime',
    ]);
    expect(isoRange(presets[1]!.getValue())).toEqual(last12Months());
  });

  it('loads the next page when the end of the list comes into view', async () => {
    vi.mocked(loadTransactions)
      .mockResolvedValueOnce(rows({ count: PAGE_SIZE }))
      .mockResolvedValueOnce(rows({ count: 1, from: PAGE_SIZE }));
    const wrapper = await mountCard();
    expect(loadTransactions).toHaveBeenCalledTimes(1);
    expect(sentinel(wrapper).exists()).toBe(true);

    isSentinelVisible.value = true;
    await flushPromises();

    expect(loadTransactions).toHaveBeenLastCalledWith({
      linkedAssetId: 'flat',
      ...last12Months(),
      limit: PAGE_SIZE,
      offset: PAGE_SIZE,
    });
    expect(wrapper.findComponent(TransactionsList).props('transactions')).toHaveLength(PAGE_SIZE + 1);
    expect(sentinel(wrapper).exists()).toBe(false);
  });

  it('stops and offers a retry when the next page fails', async () => {
    vi.mocked(loadTransactions)
      .mockResolvedValueOnce(rows({ count: PAGE_SIZE }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(rows({ count: 1, from: PAGE_SIZE }));
    const wrapper = await mountCard();

    isSentinelVisible.value = true;
    await flushPromises();

    expect(loadTransactions).toHaveBeenCalledTimes(2);
    expect(sentinel(wrapper).exists()).toBe(false);
    expect(wrapper.text()).toContain('pages.account.linkedTransactions.loadError');

    const retry = wrapper.findAll('button').find((button) => button.text() === 'common.actions.retry');
    await retry!.trigger('click');
    await flushPromises();

    expect(wrapper.findComponent(TransactionsList).props('transactions')).toHaveLength(PAGE_SIZE + 1);
  });

  it('dims rows left out of the totals and planned rows', async () => {
    vi.mocked(loadTransactions).mockResolvedValue(rows({ count: 1 }));
    const wrapper = await mountCard();

    const rowClass = wrapper.findComponent(TransactionsList).props('rowClass')!;
    expect(rowClass({ tx: { excludeFromAssetTotals: true, isPlanned: false } as TransactionModel })).toBe('opacity-60');
    expect(rowClass({ tx: { excludeFromAssetTotals: false, isPlanned: true } as TransactionModel })).toBe('opacity-60');
    expect(rowClass({ tx: { excludeFromAssetTotals: false, isPlanned: false } as TransactionModel })).toBeUndefined();
  });

  it('explains how to link when nothing is linked', async () => {
    vi.mocked(loadTransactions).mockResolvedValue([]);
    const wrapper = await mountCard();

    expect(wrapper.text()).toContain('pages.account.linkedTransactions.emptyTitle');
    expect(wrapper.text()).toContain('pages.account.linkedTransactions.empty');
  });

  it('does not claim nothing is linked while the first load waits for a connection', async () => {
    vi.mocked(loadTransactions).mockResolvedValue([]);
    onlineManager.setOnline(false);
    try {
      const wrapper = await mountCard();

      expect(loadTransactions).not.toHaveBeenCalled();
      expect(wrapper.text()).not.toContain('pages.account.linkedTransactions.empty');
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('retries a failed load', async () => {
    vi.mocked(loadTransactions)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(rows({ count: 1 }));
    const wrapper = await mountCard();
    expect(wrapper.text()).toContain('pages.account.linkedTransactions.loadError');

    const retry = wrapper.findAll('button').find((button) => button.text() === 'common.actions.retry');
    await retry!.trigger('click');
    await flushPromises();

    expect(wrapper.findComponent(TransactionsList).exists()).toBe(true);
  });
});
