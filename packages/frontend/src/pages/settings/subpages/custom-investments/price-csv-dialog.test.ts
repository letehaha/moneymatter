import { toDayKey } from '@/common/utils/date';
import { FileDropzone } from '@/components/common/dropzone';
import type { RecordId } from '@bt/shared/types';
import type { CustomSecurityPriceInput } from '@bt/shared/types/investments';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { addDays } from 'date-fns';
import { createI18n } from 'vue-i18n';

import PriceCsvDialog from './price-csv-dialog.vue';

const { mockSave } = vi.hoisted(() => ({ mockSave: vi.fn() }));

vi.mock('@/api/custom-securities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/custom-securities')>()),
  saveCustomSecurityPrices: mockSave,
}));
vi.mock('@/components/common/responsive-dialog.vue', () => ({
  default: { props: ['open'], template: '<div v-if="open"><slot /><slot name="footer" /></div>' },
}));

const messages = {
  en: {
    settings: {
      customInvestments: {
        csv: { summary: 'Rows: {count}', errorsTitle: 'Errors: {count}', latestPrice: '{price} on {date}' },
      },
    },
  },
};

const mountWithFile = async ({ lines, loadedText }: { lines: string[]; loadedText: string }) => {
  const wrapper = mount(PriceCsvDialog, {
    props: { open: true, security: { id: 'fund-id' as RecordId, currencyCode: 'USD' } },
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'en', messages, missingWarn: false, fallbackWarn: false }),
        createTestingPinia({ createSpy: vi.fn }),
        [VueQueryPlugin, { queryClient: new QueryClient() }],
      ],
      stubs: { FileDropzone: true, ScrollArea: { template: '<div><slot /></div>' } },
    },
  });
  wrapper.getComponent(FileDropzone).vm.$emit('update:modelValue', new File([lines.join('\n')], 'prices.csv'));
  await vi.waitFor(() => expect(wrapper.text()).toContain(loadedText));
  return {
    wrapper,
    submit: () =>
      wrapper.findAll('button').find((button) => button.text() === 'settings.customInvestments.csv.submit')!,
  };
};

describe('PriceCsvDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSave.mockResolvedValue({});
  });

  it('shows the latest price, and uploads a long file in parts that carry every row', async () => {
    const prices: CustomSecurityPriceInput[] = Array.from({ length: 1501 }, (_, index) => ({
      date: toDayKey({ date: addDays(new Date(2020, 0, 1), index) }),
      price: index + 0.5,
    }));
    const { wrapper, submit } = await mountWithFile({
      lines: ['Date,Price', ...prices.map(({ date, price }) => `${date},${price}`)],
      loadedText: 'Rows: 1501',
    });
    expect(wrapper.text()).toContain('$1,500.50 on 9 Feb 2024');

    await submit().trigger('click');
    await vi.waitFor(() => expect(wrapper.emitted('update:open')).toEqual([[false]]));
    expect(mockSave).toHaveBeenCalledTimes(2);
    expect(mockSave.mock.calls.map(([{ id }]) => id)).toEqual(['fund-id', 'fund-id']);
    expect(mockSave.mock.calls.flatMap(([body]) => body.prices)).toEqual(prices);
  });

  it('uploads nothing while a row is wrong', async () => {
    const { submit } = await mountWithFile({ lines: ['2025-01-02,10', '2025-01-03,abc'], loadedText: 'Errors: 1' });
    expect(submit().attributes('disabled')).toBeDefined();
    await submit().trigger('click');
    await flushPromises();
    expect(mockSave).not.toHaveBeenCalled();
  });
});
