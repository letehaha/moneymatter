import SelectField from '@/components/fields/select-field.vue';
import { DEPRECIATION_PRESET } from '@bt/shared/types';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import * as dataMocks from '@tests/mocks';
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import CreateVehicleForm from './create-vehicle-form.vue';

vi.mock('@/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/i18n')>()),
  ensureChunkLoaded: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/pages/accounts/components/vehicle-details/depreciation-chart.vue', () => ({
  __esModule: true,
  default: { props: ['timeline'], template: '<div data-testid="depreciation-chart" />' },
}));

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } });

const mountForm = async () => {
  const wrapper = mount(CreateVehicleForm, {
    global: {
      plugins: [
        createTestingPinia({
          createSpy: vi.fn,
          initialState: {
            user: { user: dataMocks.USER },
            currencies: {
              currencies: dataMocks.USER_CURRENCIES,
              systemCurrencies: dataMocks.SYSTEM_CURRENCIES,
              baseCurrency: dataMocks.USER_BASE_CURRENCY,
            },
          },
        }),
        [VueQueryPlugin, { queryClient: new QueryClient() }],
        i18n,
      ],
    },
  });
  await flushPromises();
  return wrapper;
};

type Wrapper = Awaited<ReturnType<typeof mountForm>>;

// Number inputs in order: year, purchase price, [custom rate,] salvage floor, mileage.
const typeNumber = async ({ wrapper, index, value }: { wrapper: Wrapper; index: number; value: string }) => {
  const input = wrapper.findAll<HTMLInputElement>('input[data-type="number"]')[index]!.element;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await flushPromises();
};

const pickPreset = async ({ wrapper, preset }: { wrapper: Wrapper; preset: DEPRECIATION_PRESET }) => {
  const presetField = wrapper.findAllComponents(SelectField)[2] as unknown as VueWrapper;
  presetField.vm.$emit('update:modelValue', { label: preset, value: preset });
  await flushPromises();
};

const chart = (wrapper: Wrapper) => wrapper.find('[data-testid="depreciation-chart"]');

describe('CreateVehicleForm depreciation preview', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  it('asks for the purchase price before drawing the chart', async () => {
    const wrapper = await mountForm();

    expect(chart(wrapper).exists()).toBe(false);
    expect(wrapper.text()).toContain('forms.createVehicle.previewEmpty');
  });

  it('draws the chart once a purchase price is entered', async () => {
    const wrapper = await mountForm();

    await typeNumber({ wrapper, index: 1, value: '28000' });

    expect(chart(wrapper).exists()).toBe(true);
  });

  it('asks for the custom rate when the custom preset has none', async () => {
    const wrapper = await mountForm();

    await typeNumber({ wrapper, index: 1, value: '28000' });
    await pickPreset({ wrapper, preset: DEPRECIATION_PRESET.custom });

    expect(chart(wrapper).exists()).toBe(false);
    expect(wrapper.text()).toContain('forms.createVehicle.previewNeedsCustomRate');
  });

  it('asks for a salvage floor within 0 to 100', async () => {
    const wrapper = await mountForm();

    await typeNumber({ wrapper, index: 1, value: '28000' });
    await typeNumber({ wrapper, index: 2, value: '150' });

    expect(chart(wrapper).exists()).toBe(false);
    expect(wrapper.text()).toContain('forms.createVehicle.previewNeedsSalvageFloor');
  });
});
