import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { pickLogoFields } from '@/components/common/logo-selection';
import PortfolioLogo from '@/components/common/portfolio-logo.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import HoldingPriceChart from '@/pages/portfolios/components/holding-detail/holding-price-chart.vue';
import { ROUTES_NAMES } from '@/routes/constants';
import type { RecordId } from '@bt/shared/types';
import {
  type CustomSecurityModel,
  type CustomSecurityPortfolio,
  PORTFOLIO_TYPE,
  SECURITY_TYPE,
} from '@bt/shared/types/investments';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import Detail from './detail.vue';

const { mockList, mockPrices, mockDelete, mockDeletePrice, mockReplace } = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockPrices: vi.fn(),
  mockDelete: vi.fn(),
  mockDeletePrice: vi.fn(),
  mockReplace: vi.fn(),
}));

vi.mock('@/api/custom-securities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/custom-securities')>()),
  getCustomSecurities: mockList,
  deleteCustomSecurity: mockDelete,
  deleteCustomSecurityPrice: mockDeletePrice,
}));
vi.mock('@/api/securities', () => ({ getSecurityPrices: mockPrices }));
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => ({ params: { id: 'fund-id' } }),
  useRouter: () => ({ replace: mockReplace }),
}));

const NOT_FOUND = 'settings.customInvestments.detail.notFoundTitle';

const RETIREMENT: CustomSecurityPortfolio = {
  ...pickLogoFields({}),
  id: 'p1' as RecordId,
  name: 'Retirement',
  portfolioType: PORTFOLIO_TYPE.retirement,
  isTrashed: false,
  isHeld: true,
};

const FUND: CustomSecurityModel = {
  id: 'fund-id' as RecordId,
  symbol: 'FUND',
  name: 'Private fund',
  currencyCode: 'USD',
  securityType: SECURITY_TYPE.other,
  exchangeName: null,
  latestPrice: '11.5000000000',
  latestPriceDate: '2025-01-03',
  portfolios: [],
  ...pickLogoFields({}),
};

const mountPage = async ({ cachedList }: { cachedList?: CustomSecurityModel[] } = {}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cachedList) queryClient.setQueryData(VUE_QUERY_CACHE_KEYS.customSecurities, cachedList);
  const wrapper = mount(Detail, {
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }),
        createTestingPinia({ createSpy: vi.fn }),
        [VueQueryPlugin, { queryClient }],
      ],
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        DesktopOnlyTooltip: { template: '<span><slot /></span>' },
        ResponsiveDialog: true,
        ResponsiveAlertDialog: true,
        HoldingPriceChart: true,
        DropdownMenu: { template: '<div><slot /></div>' },
        DropdownMenuTrigger: { template: '<div><slot /></div>' },
        DropdownMenuContent: { template: '<div><slot /></div>' },
        DropdownMenuItem: {
          props: ['disabled'],
          template: '<div data-menu-item :data-disabled="String(!!disabled)"><slot /></div>',
        },
      },
    },
  });
  await flushPromises();
  const buttons = ({ text }: { text: string }) => wrapper.findAll('button').filter((button) => button.text() === text);
  return {
    wrapper,
    buttons,
    openHistory: () =>
      wrapper.get('button[aria-expanded="false"][data-state="closed"]:not([aria-haspopup])').trigger('click'),
    rowDates: () => wrapper.findAll('tbody tr').map((row) => row.get('td').text()),
    rowDeletes: () => wrapper.findAll('tbody button[aria-label="common.actions.delete"]'),
    openDialog: () => wrapper.findAllComponents(ResponsiveAlertDialog).find((item) => item.props('open')),
    menuDelete: () => wrapper.findAll('[data-menu-item]').find((item) => item.text() === 'common.actions.delete')!,
  };
};

describe('custom investment detail page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrices.mockResolvedValue([
      { date: '2024-12-31T00:00:00.000Z', priceClose: 0.0042 },
      { date: '2025-01-02T00:00:00.000Z', priceClose: 10 },
      { date: '2025-01-03T00:00:00.000Z', priceClose: 11.5 },
    ]);
  });

  it('keeps the price list closed, then shows one year at a time, newest first', async () => {
    mockList.mockResolvedValue([FUND]);
    const { wrapper, buttons, openHistory, rowDates } = await mountPage();
    expect(wrapper.find('table').exists()).toBe(false);

    await openHistory();
    expect(rowDates()).toEqual(['3 Jan 2025', '2 Jan 2025']);

    await buttons({ text: '20241' })[0]!.trigger('click');
    expect(rowDates()).toEqual(['31 Dec 2024']);
    expect(wrapper.get('tbody').text()).toContain('$0.0042');
  });

  it('asks before deleting a price, one at a time', async () => {
    let finishDelete = () => {};
    mockDeletePrice.mockReturnValue(new Promise<void>((resolve) => (finishDelete = resolve)));
    mockList.mockResolvedValue([FUND]);
    const { openHistory, rowDeletes, openDialog } = await mountPage();
    await openHistory();

    await rowDeletes()[1]!.trigger('click');
    expect(mockDeletePrice).not.toHaveBeenCalled();
    openDialog()!.vm.$emit('confirm');
    await flushPromises();
    expect(mockDeletePrice.mock.calls.map(([body]) => body)).toEqual([{ id: 'fund-id', date: '2025-01-02' }]);
    const areDisabled = () => rowDeletes().map((button) => button.attributes('disabled') !== undefined);
    await vi.waitFor(() => expect(areDisabled()).toEqual([true, true]));

    finishDelete();
    await vi.waitFor(() => expect(areDisabled()).toEqual([false, false]));
    await vi.waitFor(() => expect(openDialog()).toBeUndefined());
  });

  it('lists portfolios with their logos and blocks deleting while used', async () => {
    mockPrices.mockResolvedValue([{ date: '2025-01-03T00:00:00.000Z', priceClose: 11.5 }]);
    mockList.mockResolvedValue([
      {
        ...FUND,
        portfolios: [RETIREMENT, { ...RETIREMENT, id: 'p2' as RecordId, name: 'Old', isTrashed: true }],
      },
    ]);
    const { wrapper, menuDelete } = await mountPage();

    expect(wrapper.findAllComponents(PortfolioLogo).map((logo) => logo.props('portfolio').name)).toEqual([
      'Retirement',
      'Old',
    ]);
    expect(wrapper.findAll('li a').map((link) => link.text())).toEqual(['Retirement']);
    expect(menuDelete().attributes('data-disabled')).toBe('true');
  });

  it('offers a price as the one main action when there is none', async () => {
    mockPrices.mockResolvedValue([]);
    mockList.mockResolvedValue([{ ...FUND, latestPrice: null, latestPriceDate: null }]);
    const { wrapper, buttons, menuDelete } = await mountPage();

    expect(wrapper.text()).toContain('settings.customInvestments.detail.noPrice.title');
    expect(buttons({ text: 'settings.customInvestments.updatePrice' })).toHaveLength(1);
    expect(wrapper.text()).not.toContain('settings.customInvestments.history.title');
    expect(menuDelete().attributes('data-disabled')).toBe('false');
  });

  it('charts a price of 0', async () => {
    mockPrices.mockResolvedValue([
      { date: '2025-01-02T00:00:00.000Z', priceClose: 10 },
      { date: '2025-01-03T00:00:00.000Z', priceClose: 0 },
    ]);
    mockList.mockResolvedValue([{ ...FUND, latestPrice: '0.0000000000' }]);
    const { wrapper } = await mountPage();
    const points = wrapper.getComponent(HoldingPriceChart).props('points');
    expect(points.at(-1)?.close).toBe(0);
  });

  it('shows not found for an unknown id', async () => {
    mockList.mockResolvedValue([]);
    const { wrapper } = await mountPage();
    expect(wrapper.text()).toContain(NOT_FOUND);
  });

  it('refreshes an outdated cached list before it says the investment is gone', async () => {
    let finishLoad = (_list: CustomSecurityModel[]) => {};
    mockList.mockReturnValue(new Promise<CustomSecurityModel[]>((resolve) => (finishLoad = resolve)));
    const { wrapper } = await mountPage({ cachedList: [] });
    expect(wrapper.text()).not.toContain(NOT_FOUND);
    finishLoad([FUND]);
    await vi.waitFor(() => expect(wrapper.get('h2').text()).toBe('Private fund'));

    mockList.mockRejectedValue(new Error('offline'));
    const failed = await mountPage({ cachedList: [] });
    await vi.waitFor(() => expect(failed.wrapper.text()).toContain('settings.customInvestments.loadError'));
    expect(failed.wrapper.text()).not.toContain(NOT_FOUND);
  });

  it('goes to the list after deleting the investment, without a not found message', async () => {
    mockList.mockResolvedValueOnce([FUND]).mockResolvedValue([]);
    mockDelete.mockResolvedValue(undefined);
    const { wrapper, menuDelete, openDialog } = await mountPage();
    await menuDelete().trigger('click');
    expect(mockDelete).not.toHaveBeenCalled();

    openDialog()!.vm.$emit('confirm');
    await vi.waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ name: ROUTES_NAMES.settingsCustomInvestments }));
    expect(mockDelete.mock.calls[0]![0]).toEqual({ id: 'fund-id' });
    // The list no longer holds it, and the page waits for the navigation with an empty title.
    await vi.waitFor(() => expect(wrapper.get('h2').text()).toBe('…'));
  });

  it('stays usable when deleting the investment fails', async () => {
    mockList.mockResolvedValue([FUND]);
    mockDelete.mockRejectedValue(new Error('failed'));
    const { wrapper, menuDelete, openDialog } = await mountPage();

    for (const attempt of [1, 2]) {
      await menuDelete().trigger('click');
      openDialog()!.vm.$emit('confirm');
      await vi.waitFor(() => expect(openDialog()).toBeUndefined());
      expect(mockDelete).toHaveBeenCalledTimes(attempt);
    }
    expect(mockReplace).not.toHaveBeenCalled();
    expect(wrapper.get('h2').text()).toBe('Private fund');
  });
});
