import { useCurrenciesStore } from '@/stores/currencies';
import type { CurrencyModel } from '@bt/shared/types';
import { type VueWrapper, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';

import CurrencySelectField from './currency-select-field.vue';
import SelectField from './select-field.vue';

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } });

const mountField = ({
  props = {},
  attrs = {},
  catalogue = [],
}: {
  props?: Record<string, unknown>;
  attrs?: Record<string, unknown>;
  catalogue?: { code: string; currency: string }[];
} = {}) => {
  const pinia = createPinia();
  setActivePinia(pinia);
  useCurrenciesStore().systemCurrencies = catalogue as CurrencyModel[];

  return mount(CurrencySelectField, {
    props: {
      modelValue: 'USD',
      currencies: [
        { code: 'USD', currency: 'US Dollar' },
        { code: 'EUR', currency: 'Euro' },
      ],
      ...props,
    },
    attrs,
    global: { plugins: [pinia, i18n] },
  });
};

const emitFromSelect = async ({ wrapper, value }: { wrapper: ReturnType<typeof mountField>; value: unknown }) => {
  await (wrapper.findComponent(SelectField) as unknown as VueWrapper).vm.$emit('update:modelValue', value);
};

describe('CurrencySelectField', () => {
  it('shows the selected code and name in the trigger', () => {
    const text = mountField().text();
    expect(text).toContain('USD');
    expect(text).toContain('US Dollar');
  });

  it('shows only the code in the compact trigger', () => {
    const text = mountField({ props: { compact: true } }).text();
    expect(text).toContain('USD');
    expect(text).not.toContain('US Dollar');
  });

  it('looks a missing name up in the currency catalogue', () => {
    const wrapper = mountField({
      props: { modelValue: 'PLN', currencies: [{ code: 'PLN' }] },
      catalogue: [{ code: 'PLN', currency: 'Polish Zloty' }],
    });
    expect(wrapper.text()).toContain('Polish Zloty');
  });

  it('still shows a selected code that is not in the list', () => {
    expect(mountField({ props: { modelValue: 'UAH' } }).text()).toContain('UAH');
  });

  it('shows the label of a selected leading option', () => {
    const wrapper = mountField({
      props: { modelValue: 'base', leadingOptions: [{ value: 'base', label: 'Base currency (USD)' }] },
    });
    expect(wrapper.text()).toContain('Base currency (USD)');
  });

  it('emits the code of the picked currency', async () => {
    const wrapper = mountField();
    await emitFromSelect({ wrapper, value: { value: 'EUR', code: 'EUR', name: 'Euro', label: 'EUR - Euro' } });
    expect(wrapper.emitted('update:modelValue')).toEqual([['EUR']]);
  });

  it('emits the value of a picked leading option', async () => {
    const wrapper = mountField({ props: { leadingOptions: [{ value: 'base', label: 'Base currency' }] } });
    await emitFromSelect({ wrapper, value: { value: 'base', code: null, name: '', label: 'Base currency' } });
    expect(wrapper.emitted('update:modelValue')).toEqual([['base']]);
  });

  it('ignores an unresolved selection unless the field is clearable', async () => {
    const wrapper = mountField();
    await emitFromSelect({ wrapper, value: null });
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
  });

  it('shows the placeholder for an empty code', () => {
    expect(mountField({ props: { modelValue: '', placeholder: 'Pick a currency' } }).text()).toContain(
      'Pick a currency',
    );
  });

  it('emits null when the selection is cleared', async () => {
    const wrapper = mountField({ props: { clearable: true } });
    await emitFromSelect({ wrapper, value: null });
    expect(wrapper.emitted('update:modelValue')).toEqual([[null]]);
  });

  it('passes class and data attributes to the field', () => {
    const wrapper = mountField({ attrs: { class: 'w-56', 'data-testid': 'currency-picker' } });
    const root = wrapper.find('[data-testid="currency-picker"]');
    expect(root.exists()).toBe(true);
    expect(root.classes()).toContain('w-56');
  });
});
