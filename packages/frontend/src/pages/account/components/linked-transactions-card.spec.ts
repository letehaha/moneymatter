import { loadTransactions } from '@/api/transactions';
import TransactionsList from '@/components/transactions-list/transactions-list.vue';
import type { TransactionModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin, onlineManager } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import LinkedTransactionsCard from './linked-transactions-card.vue';

vi.mock('@/api/transactions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/transactions')>()),
  loadTransactions: vi.fn(),
}));

const PAGE_SIZE = 10;
const rows = ({ count, from = 0 }: { count: number; from?: number }) =>
  Array.from({ length: count }, (_, index) => ({ id: `tx-${from + index}` }) as TransactionModel);

const mountCard = async () => {
  const wrapper = mount(LinkedTransactionsCard, {
    props: { accountId: 'flat' },
    global: {
      plugins: [
        [VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }],
        createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } }),
      ],
      stubs: { TransactionsList: true },
    },
  });
  await flushPromises();
  return wrapper;
};

describe('LinkedTransactionsCard', () => {
  beforeEach(() => {
    vi.mocked(loadTransactions).mockReset();
  });

  it('lists the transactions linked to the account, planned markers on', async () => {
    vi.mocked(loadTransactions).mockResolvedValue(rows({ count: 2 }));
    const wrapper = await mountCard();

    expect(loadTransactions).toHaveBeenCalledWith({ linkedAssetId: 'flat', limit: PAGE_SIZE, offset: 0 });
    const list = wrapper.findComponent(TransactionsList);
    expect(list.props('transactions').map(({ id }) => id)).toEqual(['tx-0', 'tx-1']);
    expect(list.props('rawList')).toBe(true);
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it('loads the next page on request', async () => {
    vi.mocked(loadTransactions)
      .mockResolvedValueOnce(rows({ count: PAGE_SIZE }))
      .mockResolvedValueOnce(rows({ count: 1, from: PAGE_SIZE }));
    const wrapper = await mountCard();

    await wrapper.find('button').trigger('click');
    await flushPromises();

    expect(loadTransactions).toHaveBeenLastCalledWith({ linkedAssetId: 'flat', limit: PAGE_SIZE, offset: PAGE_SIZE });
    expect(wrapper.findComponent(TransactionsList).props('transactions')).toHaveLength(PAGE_SIZE + 1);
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it('explains how to link when nothing is linked', async () => {
    vi.mocked(loadTransactions).mockResolvedValue([]);
    const wrapper = await mountCard();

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

    await wrapper.find('button').trigger('click');
    await flushPromises();

    expect(wrapper.findComponent(TransactionsList).exists()).toBe(true);
  });
});
