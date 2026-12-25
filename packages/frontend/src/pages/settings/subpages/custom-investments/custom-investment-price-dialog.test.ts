import { toDayKey } from '@/common/utils/date';
import { ROUTES_NAMES } from '@/routes/constants';
import type { RecordId } from '@bt/shared/types';
import type { CustomSecurityPriceInput } from '@bt/shared/types/investments';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { RouterLinkStub, flushPromises, mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import CustomInvestmentPriceDialog from './custom-investment-price-dialog.vue';

const { mockSave, mockPrices } = vi.hoisted(() => ({ mockSave: vi.fn(), mockPrices: vi.fn() }));

vi.mock('@/api/custom-securities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/custom-securities')>()),
  saveCustomSecurityPrices: mockSave,
}));
vi.mock('@/api/securities', () => ({ getSecurityPrices: mockPrices }));
vi.mock('@/components/common/responsive-dialog.vue', () => ({
  default: { props: ['open'], template: '<div v-if="open"><slot /><slot name="footer" /></div>' },
}));

const REPLACE_NOTE = 'dialogs.customInvestment.price.replaceNote';
const REPLACE_UNKNOWN_NOTE = 'dialogs.customInvestment.price.replaceUnknownNote';

// The link renders only through the message's placeholder.
const messages = { en: { dialogs: { customInvestment: { price: { aiNote: '{link}' } } } } };

const mountDialog = async ({ editedPrice }: { editedPrice?: CustomSecurityPriceInput } = {}) => {
  const wrapper = mount(CustomInvestmentPriceDialog, {
    props: { open: true, security: { id: 'fund-id' as RecordId, symbol: 'FUND', currencyCode: 'USD' }, editedPrice },
    global: {
      stubs: { RouterLink: RouterLinkStub },
      plugins: [
        createI18n({ legacy: false, locale: 'en', messages, missingWarn: false, fallbackWarn: false }),
        createTestingPinia({ createSpy: vi.fn }),
        [VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }],
      ],
    },
  });
  await flushPromises();
  return {
    wrapper,
    priceInput: () => wrapper.get('input[placeholder="dialogs.customInvestment.price.placeholder"]'),
    submit: async () => {
      await wrapper.get('form').trigger('submit');
      await flushPromises();
    },
  };
};

describe('CustomInvestmentPriceDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSave.mockResolvedValue({});
    mockPrices.mockResolvedValue([{ date: '2025-01-02T00:00:00.000Z', priceClose: 10 }]);
  });

  it('saves an edited price under its original day', async () => {
    const { wrapper, priceInput, submit } = await mountDialog({ editedPrice: { date: '2025-01-02', price: 10 } });
    expect(wrapper.find('input[type="date"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain(REPLACE_NOTE);

    await priceInput().setValue('12.5');
    await submit();
    expect(mockSave.mock.calls).toEqual([[{ id: 'fund-id', prices: [{ date: '2025-01-02', price: 12.5 }] }]]);
  });

  it('warns that adding a price on a stored day replaces it', async () => {
    const { wrapper, priceInput, submit } = await mountDialog();
    await vi.waitFor(() => expect(wrapper.text()).not.toContain(REPLACE_UNKNOWN_NOTE));
    expect(wrapper.text()).not.toContain(REPLACE_NOTE);

    await wrapper.get('input[type="date"]').setValue('2025-01-02');
    expect(wrapper.text()).toContain(REPLACE_NOTE);

    await priceInput().setValue('12');
    await submit();
    expect(mockSave.mock.calls).toEqual([[{ id: 'fund-id', prices: [{ date: '2025-01-02', price: 12 }] }]]);
  });

  it('warns about a possible replacement while the stored prices are unknown', async () => {
    mockPrices.mockReturnValue(new Promise(() => {}));
    expect((await mountDialog()).wrapper.text()).toContain(REPLACE_UNKNOWN_NOTE);

    mockPrices.mockRejectedValue(new Error('offline'));
    expect((await mountDialog()).wrapper.text()).toContain(REPLACE_UNKNOWN_NOTE);

    const editing = await mountDialog({ editedPrice: { date: '2025-01-02', price: 10 } });
    expect(editing.wrapper.text()).not.toContain(REPLACE_UNKNOWN_NOTE);
  });

  it('links to the AI connectors when adding a price, not when editing one', async () => {
    const adding = await mountDialog();
    expect(adding.wrapper.getComponent(RouterLinkStub).props('to')).toEqual({
      name: ROUTES_NAMES.settingsAiConnectedApps,
    });

    const editing = await mountDialog({ editedPrice: { date: '2025-01-02', price: 10 } });
    expect(editing.wrapper.findComponent(RouterLinkStub).exists()).toBe(false);
  });

  it('sends nothing without a price, and dates a new one today', async () => {
    const { wrapper, priceInput, submit } = await mountDialog();
    await submit();
    expect(mockSave).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('dialogs.customInvestment.errors.price');

    await priceInput().setValue('0');
    await submit();
    expect(mockSave.mock.calls[0]![0].prices).toEqual([{ date: toDayKey({ date: new Date() }), price: 0 }]);
  });
});
