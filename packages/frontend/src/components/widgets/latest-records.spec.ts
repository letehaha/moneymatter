import { loadTransactions } from '@/api/transactions';
import type { DashboardWidgetConfig } from '@/api/user-settings';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import * as dataMocks from '@tests/mocks';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, provide, ref } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';

import LatestRecords from './latest-records.vue';

vi.mock('@/api/transactions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/transactions')>()),
  loadTransactions: vi.fn(),
}));

vi.mock('@/composable/data-queries/subscriptions', () => ({
  useSubscriptionsList: () => ({ data: ref([]), isFetching: ref(false) }),
}));

vi.mock('@/composable/data-queries/user-settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/composable/data-queries/user-settings')>()),
  useUserSettings: () => ({ data: ref({}), isUpdating: ref(false), isPending: ref(false) }),
}));

vi.mock('@/stores', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/stores')>()),
  useRootStore: () => ({ isAppInitialized: ref(true) }),
}));

const mountLatestRecords = async ({ config }: { config?: Record<string, unknown> } = {}) => {
  const widgetConfigRef = ref<DashboardWidgetConfig>({
    widgetId: 'latest-records',
    id: 'latest-records',
    colSpan: 1,
    config,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }],
  });
  const i18n = createI18n({
    legacy: false,
    locale: 'en',
    missingWarn: false,
    fallbackWarn: false,
    messages: { en: {} },
  });

  const Host = defineComponent({
    setup() {
      provide('dashboard-widget-config', widgetConfigRef);
      provide('dashboard-save-widget-config', vi.fn());
      return () => h(LatestRecords);
    },
  });

  const wrapper = mount(Host, {
    global: {
      plugins: [
        createTestingPinia({
          createSpy: vi.fn,
          initialState: {
            root: { isAppInitialized: true },
            user: { user: dataMocks.USER },
            currencies: {
              currencies: dataMocks.USER_CURRENCIES,
              systemCurrencies: dataMocks.SYSTEM_CURRENCIES,
              baseCurrency: dataMocks.USER_BASE_CURRENCY,
            },
          },
        }),
        [VueQueryPlugin, { queryClient }],
        router,
        i18n,
      ],
      stubs: {
        LatestRecordsSettingsPopover: true,
        SubscriptionMarkPaidDialog: true,
        TransactionsList: true,
      },
    },
  });

  await flushPromises();
  return { wrapper, widgetConfigRef };
};

describe('LatestRecords excluded categories', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    vi.mocked(loadTransactions).mockReset();
    vi.mocked(loadTransactions).mockResolvedValue([]);
  });

  it('omits excludedCategoryIds and hides the badge when no categories are excluded', async () => {
    const { wrapper } = await mountLatestRecords();

    expect(vi.mocked(loadTransactions)).toHaveBeenCalledWith(
      expect.objectContaining({
        excludedCategoryIds: undefined,
      }),
    );
    expect(wrapper.find('[data-testid="lr-excluded-badge"]').exists()).toBe(false);
  });

  it('passes excludedCategoryIds to loadTransactions, shows the badge, and refetches when exclusions change', async () => {
    const { wrapper, widgetConfigRef } = await mountLatestRecords({
      config: { excludedCategoryIds: ['cat-1', 'cat-2'] },
    });

    expect(vi.mocked(loadTransactions)).toHaveBeenCalledWith(
      expect.objectContaining({
        excludedCategoryIds: ['cat-1', 'cat-2'],
      }),
    );
    const badge = wrapper.find('[data-testid="lr-excluded-badge"]');
    expect(badge.exists()).toBe(true);
    expect(badge.text()).toContain('2');

    vi.mocked(loadTransactions).mockClear();
    widgetConfigRef.value = {
      ...widgetConfigRef.value,
      config: { excludedCategoryIds: ['cat-3'] },
    };
    await flushPromises();

    expect(vi.mocked(loadTransactions)).toHaveBeenCalledWith(
      expect.objectContaining({
        excludedCategoryIds: ['cat-3'],
      }),
    );
    expect(wrapper.find('[data-testid="lr-excluded-badge"]').text()).toContain('1');
  });
});
