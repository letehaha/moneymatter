import { pickLogoFields } from '@/components/common/logo-selection';
import { useUserStore } from '@/stores';
import type { RecordId } from '@bt/shared/types';
import { type CustomSecurityModel, SECURITY_TYPE } from '@bt/shared/types/investments';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { format } from 'date-fns';
import { createI18n } from 'vue-i18n';

import CustomInvestmentFormDialog from './custom-investment-form-dialog.vue';

const { mockCreate, mockUpdate } = vi.hoisted(() => ({ mockCreate: vi.fn(), mockUpdate: vi.fn() }));

vi.mock('@/api/custom-securities', () => ({ createCustomSecurity: mockCreate, updateCustomSecurity: mockUpdate }));
vi.mock('@/components/common/responsive-dialog.vue', () => ({
  default: { props: ['open'], template: '<div v-if="open"><slot /><slot name="footer" /></div>' },
}));

const FUND: CustomSecurityModel = {
  id: 'fund-id' as RecordId,
  symbol: 'FUND',
  name: 'Private fund',
  currencyCode: 'EUR',
  securityType: SECURITY_TYPE.mutual_fund,
  exchangeName: 'Broker',
  latestPrice: '10',
  latestPriceDate: '2025-01-02',
  portfolios: [],
  ...pickLogoFields({}),
};

const mountDialog = async ({
  security,
  isGated = false,
}: { security?: CustomSecurityModel; isGated?: boolean } = {}) => {
  const currencies = [{ code: 'EUR', currency: 'Euro' }];
  const pinia = createTestingPinia({
    createSpy: vi.fn,
    initialState: { currencies: { systemCurrencies: currencies, baseCurrency: { currencyCode: 'EUR' } } },
  });
  vi.mocked(useUserStore().isFeatureGated).mockReturnValue(isGated);
  const wrapper = mount(CustomInvestmentFormDialog, {
    props: { open: false, security },
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }),
        pinia,
        [VueQueryPlugin, { queryClient: new QueryClient() }],
      ],
    },
  });
  await wrapper.setProps({ open: true });
  const field = ({ key }: { key: string }) => wrapper.find(`input[placeholder="dialogs.customInvestment.${key}"]`);
  const submit = async () => {
    await wrapper.find('form').trigger('submit');
    await flushPromises();
  };
  return { wrapper, field, submit };
};

describe('CustomInvestmentFormDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreate.mockResolvedValue(FUND);
    mockUpdate.mockResolvedValue(FUND);
  });

  it('creates with the first price dated today and reports the new investment', async () => {
    const { wrapper, field, submit } = await mountDialog();

    await submit();
    expect(mockCreate).not.toHaveBeenCalled();

    await field({ key: 'form.symbolPlaceholder' }).setValue(' FUND ');
    await field({ key: 'form.namePlaceholder' }).setValue('Private fund');
    await field({ key: 'price.placeholder' }).setValue('12.3456');
    wrapper.findComponent({ name: 'select-field' }).vm.$emit('update:modelValue', { value: SECURITY_TYPE.other });
    await submit();

    expect(mockCreate.mock.calls[0]![0]).toEqual({
      symbol: 'FUND',
      name: 'Private fund',
      securityType: SECURITY_TYPE.other,
      currencyCode: 'EUR',
      exchangeName: null,
      price: { date: format(new Date(), 'yyyy-MM-dd'), price: 12.3456 },
    });
    expect(wrapper.emitted('created')).toEqual([[FUND]]);
  });

  it('creates without a price when it is left empty', async () => {
    const { wrapper, field, submit } = await mountDialog();
    await field({ key: 'form.symbolPlaceholder' }).setValue('FUND');
    await field({ key: 'form.namePlaceholder' }).setValue('Private fund');
    wrapper.findComponent({ name: 'select-field' }).vm.$emit('update:modelValue', { value: SECURITY_TYPE.other });
    await submit();

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0]![0]).not.toHaveProperty('price');
  });

  it('sends a picked logo, and clears a stored image only when it was removed', async () => {
    const editing = await mountDialog({ security: { ...FUND, logoImageId: 'image-id' } });
    const logoField = () => editing.wrapper.findComponent({ name: 'logo-square-field' });
    expect(logoField().props('modelValue')).toEqual({ kind: 'image', imageId: 'image-id' });
    await editing.submit();
    expect(mockUpdate.mock.calls[0]![0]).not.toHaveProperty('logoImage');

    await editing.wrapper.setProps({ open: false });
    await editing.wrapper.setProps({ open: true });
    logoField().vm.$emit('update:modelValue', null);
    await editing.submit();
    expect(mockUpdate.mock.calls[1]![0]).toMatchObject({ logoImage: null, logoInitials: null });
  });

  it('swaps the form for the Plus prompt when creating without Plus, but still edits', async () => {
    const creating = await mountDialog({ isGated: true });
    expect(creating.wrapper.find('form').exists()).toBe(false);
    expect(creating.wrapper.find('button[type="submit"]').exists()).toBe(false);
    expect(creating.wrapper.text()).toContain('billing.planRequired.plus');

    const editing = await mountDialog({ security: FUND, isGated: true });
    expect(editing.wrapper.find('form').exists()).toBe(true);
  });

  it('edits without sending the currency or a price', async () => {
    const { field, submit } = await mountDialog({ security: FUND });

    expect(field({ key: 'price.placeholder' }).exists()).toBe(false);
    await field({ key: 'form.exchangePlaceholder' }).setValue('');
    await submit();

    expect(mockUpdate.mock.calls[0]![0]).toEqual({
      id: 'fund-id',
      symbol: 'FUND',
      name: 'Private fund',
      securityType: SECURITY_TYPE.mutual_fund,
      exchangeName: null,
    });
  });
});
