import { loadRefundRecommendations, loadTransactions } from '@/api/transactions';
import { TRANSACTION_TYPES, type TransactionModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Ref, computed, ref } from 'vue';
import { createI18n } from 'vue-i18n';

import RefundRecordsList from './refund-records-list.vue';

vi.mock('@/api/transactions');

// jsdom has no layout, so the real virtualizer renders no rows.
vi.mock('@/composable/virtualized-infinite-scroll', () => ({
  useVirtualizedInfiniteScroll: ({ items }: { items: Ref<TransactionModel[]> }) => ({
    virtualRows: computed(() => items.value.map((item, index) => ({ key: item.id, index, start: 0 }))),
    totalSize: ref(0),
  }),
}));

const SEARCH_DEBOUNCE_MS = 350;

const tx = ({ id }: { id: string }) => ({ id, time: new Date('2026-12-01') }) as unknown as TransactionModel;

const mountList = async () => {
  const wrapper = mount(RefundRecordsList, {
    props: {
      transactionType: TRANSACTION_TYPES.expense,
      selectedTransactions: [],
      onSelect: vi.fn(),
      role: null,
      currentTime: new Date('2026-12-25'),
      originTransactionId: 'origin',
    },
    global: {
      plugins: [
        [VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }],
        createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } }),
      ],
      stubs: {
        ScrollArea: { template: '<div><slot /></div>' },
        DesktopOnlyTooltip: true,
        TransactionRecrod: {
          props: ['tx'],
          template: `<div data-row @click="$emit('record-click', [tx])">{{ tx.id }}</div>`,
        },
        TransactionRecordSkeleton: { template: '<div data-skeleton />' },
      },
    },
  });
  await flushPromises();
  return wrapper;
};

type Wrapper = Awaited<ReturnType<typeof mountList>>;
const rows = ({ wrapper }: { wrapper: Wrapper }) => wrapper.findAll('[data-row]').map((row) => row.text());
const skeletons = ({ wrapper }: { wrapper: Wrapper }) => wrapper.findAll('[data-skeleton]').length;
const I18N = 'dialogs.manageTransaction.refundRecordsList';
const END_OF_LIST = `${I18N}.noMoreTransactions`;
const PAGE_SIZE = 15;

describe('RefundRecordsList', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.mocked(loadRefundRecommendations).mockResolvedValue([tx({ id: 'recommended' })]);
    vi.mocked(loadTransactions).mockResolvedValue([tx({ id: 'recommended' }), tx({ id: 'other' })]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('keeps the rows on screen while the first tick narrows the list, then shows the narrowed one', async () => {
    const wrapper = await mountList();
    expect(rows({ wrapper })).toEqual(['recommended', 'other']);

    const recommendations = Promise.withResolvers<TransactionModel[]>();
    const list = Promise.withResolvers<TransactionModel[]>();
    vi.mocked(loadRefundRecommendations).mockReturnValue(recommendations.promise);
    vi.mocked(loadTransactions).mockReturnValue(list.promise);
    await wrapper.setProps({ role: 'refund', selectedTransactions: [tx({ id: 'recommended' })] });
    await flushPromises();

    expect(loadTransactions).toHaveBeenCalledTimes(2);
    expect(rows({ wrapper })).toEqual(['recommended', 'other']);
    expect(skeletons({ wrapper })).toBe(0);
    expect(wrapper.text()).toContain(`${I18N}.recommendedLabel`);
    expect(wrapper.text()).toContain(END_OF_LIST);

    // Until the narrowed list arrives, a row can be unticked but not ticked.
    const onSelect = vi.mocked(wrapper.props('onSelect'));
    await wrapper.findAll('[data-row]')[1]!.trigger('click');
    expect(onSelect).not.toHaveBeenCalled();
    await wrapper.findAll('[data-row]')[0]!.trigger('click');
    expect(onSelect).toHaveBeenCalledTimes(1);

    recommendations.resolve([]);
    list.resolve(Array.from({ length: PAGE_SIZE }, (_, i) => tx({ id: `narrowed-${i}` })));
    await flushPromises();
    expect(rows({ wrapper })).toHaveLength(PAGE_SIZE);
    expect(wrapper.text()).not.toContain(END_OF_LIST);
    await wrapper.findAll('[data-row]')[0]!.trigger('click');
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it.each([
    { name: 'a settled list', role: null },
    { name: 'a list still refetching after a tick', role: 'refund' as const },
  ])('shows skeletons, then the empty state, when a search with no matches follows $name', async ({ role }) => {
    const wrapper = await mountList();
    vi.mocked(loadTransactions).mockReturnValue(new Promise(() => {}));
    await wrapper.setProps({ role });

    const search = Promise.withResolvers<TransactionModel[]>();
    vi.mocked(loadTransactions).mockReturnValue(search.promise);
    await wrapper.find('input').setValue('jacket');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    await flushPromises();

    expect(rows({ wrapper })).toEqual([]);
    expect(skeletons({ wrapper })).toBeGreaterThan(0);
    expect(wrapper.text()).not.toContain(END_OF_LIST);

    search.resolve([]);
    await flushPromises();
    expect(skeletons({ wrapper })).toBe(0);
    expect(wrapper.text()).toContain(`${I18N}.noSearchResults`);
  });

  it('allows more ticks once the list has refetched, even if hidden recommendations never load', async () => {
    const wrapper = await mountList();
    await wrapper.find('input').setValue('jacket');
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS);
    await flushPromises();

    vi.mocked(loadRefundRecommendations).mockReturnValue(new Promise(() => {}));
    await wrapper.setProps({ role: 'refund' });
    await flushPromises();
    await wrapper.findAll('[data-row]')[0]!.trigger('click');

    expect(wrapper.props('onSelect')).toHaveBeenCalledTimes(1);
  });
});
