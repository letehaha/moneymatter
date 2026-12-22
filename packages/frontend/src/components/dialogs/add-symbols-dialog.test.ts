import { pickLogoFields } from '@/components/common/logo-selection';
import { ApiErrorResponseError } from '@/js/errors';
import { API_ERROR_CODES, type RecordId } from '@bt/shared/types';
import { ASSET_CLASS, type CustomSecurityModel, SECURITY_TYPE } from '@bt/shared/types/investments';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import AddSymbolsDialog from './add-symbols-dialog.vue';

const mocks = vi.hoisted(() => ({
  getCustomSecurities: vi.fn(),
  getHoldings: vi.fn(),
  createHolding: vi.fn(),
  addNotification: vi.fn(),
  addErrorNotification: vi.fn(),
}));

vi.mock('@/api/securities', () => ({ searchSecurities: async () => [] }));
vi.mock('@/api/custom-securities', () => ({ getCustomSecurities: mocks.getCustomSecurities }));
vi.mock('@/api/holdings', () => ({ getHoldings: mocks.getHoldings, createHolding: mocks.createHolding }));
vi.mock('@/components/notification-center', () => ({
  NotificationType: { success: 'success', error: 'error' },
  useNotificationCenter: () => ({
    addNotification: mocks.addNotification,
    addErrorNotification: mocks.addErrorNotification,
  }),
}));
vi.mock('@/components/common/responsive-dialog.vue', () => ({
  default: { props: ['open'], template: '<div v-if="open"><slot /></div>' },
}));
vi.mock('@/components/lib/ui/scroll-area', () => ({ ScrollArea: { template: '<div><slot /></div>' } }));
vi.mock('./custom-investment-form-dialog.vue', () => ({
  default: { name: 'custom-investment-form-dialog', emits: ['created'], template: '<div />' },
}));

const FUND: CustomSecurityModel = {
  id: 'fund-id' as RecordId,
  symbol: 'FUND',
  name: 'Private equity',
  currencyCode: 'EUR',
  securityType: SECURITY_TYPE.mutual_fund,
  exchangeName: null,
  latestPrice: null,
  latestPriceDate: null,
  portfolios: [],
  ...pickLogoFields({}),
};
const HELD: CustomSecurityModel = { ...FUND, id: 'held-id' as RecordId, symbol: 'HELD', name: 'Private loan' };

const mountDialog = async () => {
  const wrapper = mount(AddSymbolsDialog, {
    props: { open: true, portfolioId: 'portfolio-id' },
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }),
        [VueQueryPlugin, { queryClient: new QueryClient() }],
      ],
    },
  });
  await flushPromises();
  const row = ({ name }: { name: string }) =>
    wrapper.findAll('li button').find((button) => button.text().includes(name));
  const create = async () => {
    wrapper.findComponent({ name: 'custom-investment-form-dialog' }).vm.$emit('created', FUND);
    await flushPromises();
  };
  return { wrapper, row, create };
};

describe('AddSymbolsDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCustomSecurities.mockResolvedValue([FUND, HELD]);
    mocks.getHoldings.mockResolvedValue([{ securityId: HELD.id }]);
    mocks.createHolding.mockResolvedValue({ securityId: FUND.id });
  });

  it('adds a custom investment found by name and disables one the portfolio holds', async () => {
    const { wrapper, row } = await mountDialog();
    expect(row({ name: FUND.name })).toBeUndefined();

    await wrapper.find('input').setValue('private');
    expect(row({ name: HELD.name })!.attributes('disabled')).toBeDefined();
    await row({ name: FUND.name })!.trigger('click');
    await flushPromises();

    expect(mocks.createHolding.mock.calls).toEqual([
      [{ portfolioId: 'portfolio-id', securityId: FUND.id, quantity: 0, costBasis: 0 }],
    ]);
    expect(wrapper.emitted('updated')).toEqual([[{ securityId: FUND.id }]]);
  });

  it('adds an investment right after it is created', async () => {
    const { wrapper, create } = await mountDialog();
    await create();

    expect(mocks.createHolding.mock.calls).toEqual([
      [{ portfolioId: 'portfolio-id', securityId: FUND.id, quantity: 0, costBasis: 0 }],
    ]);
    expect(wrapper.emitted('updated')).toEqual([[{ securityId: FUND.id }]]);
  });

  it('keeps a created investment listed, whatever the tab, when adding it fails', async () => {
    mocks.createHolding.mockRejectedValue(
      new ApiErrorResponseError('request failed', { code: API_ERROR_CODES.conflict, message: 'Portfolio is locked' }),
    );
    const { wrapper, row, create } = await mountDialog();
    await wrapper.find(`button[data-value="${ASSET_CLASS.crypto}"]`).trigger('click');
    await create();

    expect(mocks.addErrorNotification.mock.calls).toEqual([['Portfolio is locked']]);
    expect(wrapper.emitted('updated')).toBeUndefined();
    expect(row({ name: FUND.name })!.attributes('disabled')).toBeUndefined();
  });
});
