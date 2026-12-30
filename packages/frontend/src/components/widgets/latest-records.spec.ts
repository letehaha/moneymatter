import { loadTransactions } from '@/api/transactions';
import type { DashboardWidgetConfig } from '@/api/user-settings';
import { ROUTES_NAMES } from '@/routes/constants';
import type { RecordId } from '@bt/shared/types';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import * as dataMocks from '@tests/mocks';
import { flushPromises, mount } from '@vue/test-utils';
import { addHours } from 'date-fns';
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
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/transactions', name: ROUTES_NAMES.transactions, component: { template: '<div />' } },
    ],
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
});

describe('LatestRecords excluded categories', () => {
  beforeEach(() => {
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

describe('LatestRecords future-dated rows', () => {
  const hoursFromNow = ({ hours }: { hours: number }) => addHours(new Date(), hours);

  it('shows a real row the bank dated ahead of today, and cuts off only planned rows at now', async () => {
    const realAhead = dataMocks.buildExternalIncomeTransaction({
      id: 'real-ahead' as RecordId,
      time: hoursFromNow({ hours: 24 }),
      isPlanned: false,
    });
    const realPast = dataMocks.buildExternalIncomeTransaction({
      id: 'real-past' as RecordId,
      time: hoursFromNow({ hours: -1 }),
      isPlanned: false,
    });
    const plannedPast = dataMocks.buildSystemExpenseTransaction({
      id: 'planned-past' as RecordId,
      time: hoursFromNow({ hours: -0.5 }),
      isPlanned: true,
    });
    const plannedAhead = dataMocks.buildSystemExpenseTransaction({
      id: 'planned-ahead' as RecordId,
      time: hoursFromNow({ hours: 1 }),
      isPlanned: true,
    });
    vi.mocked(loadTransactions).mockImplementation(async ({ isPlanned }) =>
      isPlanned ? [plannedAhead, plannedPast] : [realAhead, realPast],
    );

    const { wrapper } = await mountLatestRecords();

    const calls = vi.mocked(loadTransactions).mock.calls.map(([params]) => params);
    const realCall = calls.find((params) => params.isPlanned === false);
    expect(realCall).toBeDefined();
    expect(realCall).not.toHaveProperty('to');
    const plannedCall = calls.find((params) => params.isPlanned === true);
    expect(new Date(plannedCall!.to!).getTime()).toBeLessThanOrEqual(Date.now());

    const shown = wrapper.findComponent({ name: 'TransactionsList' }).props('transactions') as { id: string }[];
    expect(shown.map(({ id }) => id)).toEqual(['real-ahead', 'planned-past', 'real-past']);
  });

  it('asks for no planned rows when the widget hides them', async () => {
    vi.mocked(loadTransactions).mockResolvedValue([]);

    await mountLatestRecords({ config: { includePlanned: false } });

    const calls = vi.mocked(loadTransactions).mock.calls.map(([params]) => params);
    expect(calls).toEqual([expect.objectContaining({ isPlanned: false })]);
  });
});
