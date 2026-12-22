import { pickLogoFields } from '@/components/common/logo-selection';
import type { RecordId } from '@bt/shared/types';
import { type CustomSecurityModel, SECURITY_TYPE } from '@bt/shared/types/investments';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import CustomInvestmentPriceDialog from './custom-investment-price-dialog.vue';
import Index from './index.vue';

const { mockList } = vi.hoisted(() => ({ mockList: vi.fn() }));

vi.mock('@/api/custom-securities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/custom-securities')>()),
  getCustomSecurities: mockList,
}));

const FUND: CustomSecurityModel = {
  id: 'fund-id' as RecordId,
  symbol: 'FUND',
  name: 'Private fund',
  currencyCode: 'USD',
  securityType: SECURITY_TYPE.mutual_fund,
  exchangeName: null,
  latestPrice: '11.5000000000',
  latestPriceDate: '2025-01-03',
  portfolios: [],
  ...pickLogoFields({}),
};
const BOND: CustomSecurityModel = {
  ...FUND,
  id: 'bond-id' as RecordId,
  symbol: 'BND',
  name: 'Local bond',
  securityType: SECURITY_TYPE.bond,
};

describe('custom investments list page', () => {
  it('filters by type and back, and opens the price dialog for the clicked row', async () => {
    mockList.mockResolvedValue([FUND, BOND]);
    const wrapper = mount(Index, {
      global: {
        plugins: [
          createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false }),
          createTestingPinia({ createSpy: vi.fn }),
          [VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }],
        ],
        stubs: {
          RouterLink: { template: '<a><slot /></a>' },
          SelectField: true,
          CustomInvestmentFormDialog: true,
          CustomInvestmentPriceDialog: true,
        },
      },
    });
    await flushPromises();
    const names = () => wrapper.findAll('a').map((link) => link.text());
    expect(names()).toEqual(['Local bond', 'Private fund']);

    const typeField = wrapper.findAllComponents({ name: 'SelectField' })[0]!;
    const options = typeField.props('values') as { value: string }[];
    expect(options.map(({ value }) => value)).toEqual(['all', SECURITY_TYPE.mutual_fund, SECURITY_TYPE.bond]);
    typeField.vm.$emit('update:modelValue', options[2]);
    await flushPromises();
    expect(names()).toEqual(['Local bond']);
    typeField.vm.$emit('update:modelValue', options[0]);
    await flushPromises();
    expect(names()).toHaveLength(2);

    await wrapper.findAll('button[aria-label="settings.customInvestments.list.updatePriceOf"]')[1]!.trigger('click');
    const dialog = wrapper.getComponent(CustomInvestmentPriceDialog);
    expect(dialog.props()).toMatchObject({ open: true, security: { id: 'fund-id' } });
  });
});
