import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { createI18n } from 'vue-i18n';

import AccountCategoryPicker from './account-category-picker.vue';

const mountPicker = ({
  hideValueTracked,
  includeVehicle,
}: { hideValueTracked?: boolean; includeVehicle?: boolean } = {}) =>
  mount(AccountCategoryPicker, {
    props: { modelValue: ACCOUNT_CATEGORIES.general, label: 'Category', hideValueTracked, includeVehicle },
    global: {
      plugins: [
        createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } }),
      ],
    },
  });

describe('AccountCategoryPicker', () => {
  it('offers the asset category for a new account', () => {
    const wrapper = mountPicker();

    expect(wrapper.find('[data-testid="account-category-asset"]').exists()).toBe(true);
  });

  it('offers the vehicle tile only when asked to', () => {
    expect(mountPicker().find('[data-testid="account-category-vehicle"]').exists()).toBe(false);
    expect(mountPicker({ includeVehicle: true }).find('[data-testid="account-category-vehicle"]').exists()).toBe(true);
  });

  it('leaves the asset category and its empty section out when value-tracked categories are hidden', () => {
    const wrapper = mountPicker({ hideValueTracked: true });

    expect(wrapper.find('[data-testid="account-category-asset"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="account-category-general"]').exists()).toBe(true);
    expect(wrapper.findAll('section')).toHaveLength(3);
  });
});
