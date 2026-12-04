import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import CreateAccountDialog from './create-account-dialog.vue';

vi.mock('@/components/common/responsive-dialog.vue', () => ({
  default: {
    props: ['open'],
    emits: ['update:open'],
    template:
      '<div><button data-testid="open" @click="$emit(\'update:open\', true)" /><button data-testid="close" @click="$emit(\'update:open\', false)" /><slot v-if="open" /></div>',
  },
}));

vi.mock('@/components/forms/create-account-form.vue', () => ({
  default: {
    props: ['category'],
    template:
      '<div data-testid="account-form"><span data-testid="form-category">{{ category }}</span><button data-testid="submit" @click="$emit(\'created\')" /><slot name="secondary-action" /></div>',
  },
}));

vi.mock('@/components/forms/create-vehicle-form.vue', () => ({
  default: { template: '<div data-testid="vehicle-form"><slot name="secondary-action" /></div>' },
}));

vi.mock('@/lib/posthog', () => ({ trackAnalyticsEvent: vi.fn() }));

const { completeTask } = vi.hoisted(() => ({ completeTask: vi.fn() }));
vi.mock('@/stores/onboarding', () => ({ useOnboardingStore: () => ({ completeTask }) }));

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } });

const mountDialog = async ({ defaultCategory }: { defaultCategory?: ACCOUNT_CATEGORIES } = {}) => {
  const wrapper = mount(CreateAccountDialog, { props: { defaultCategory }, global: { plugins: [i18n] } });
  await wrapper.find('[data-testid="open"]').trigger('click');
  await flushPromises();
  return wrapper;
};

const pickTile = async ({
  wrapper,
  category,
}: {
  wrapper: Awaited<ReturnType<typeof mountDialog>>;
  category: string;
}) => {
  wrapper
    .find(`[data-testid="account-category-${category}"]`)
    .element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  await flushPromises();
};

describe('CreateAccountDialog', () => {
  it('opens with no category selected', async () => {
    const wrapper = await mountDialog();

    expect(wrapper.find('[data-state="checked"]').exists()).toBe(false);
  });

  it('opens the vehicle form when the vehicle tile is picked', async () => {
    const wrapper = await mountDialog();

    await pickTile({ wrapper, category: ACCOUNT_CATEGORIES.vehicle });

    expect(wrapper.find('[data-testid="vehicle-form"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="account-form"]').exists()).toBe(false);
  });

  it('opens the account form with the picked category and goes back on change', async () => {
    const wrapper = await mountDialog();

    await pickTile({ wrapper, category: ACCOUNT_CATEGORIES.creditCard });
    expect(wrapper.find('[data-testid="form-category"]').text()).toBe(ACCOUNT_CATEGORIES.creditCard);

    await wrapper.find('[data-testid="change-account-category"]').trigger('click');
    expect(wrapper.find('[data-testid="account-form"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="account-category-vehicle"]').exists()).toBe(true);
  });

  it('goes back to the type step from the vehicle form', async () => {
    const wrapper = await mountDialog();

    await pickTile({ wrapper, category: ACCOUNT_CATEGORIES.vehicle });
    await wrapper.find('[data-testid="create-account-back"]').trigger('click');

    expect(wrapper.find('[data-testid="vehicle-form"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="account-category-vehicle"]').exists()).toBe(true);
  });

  it('skips the type step when a default category is passed', async () => {
    const wrapper = await mountDialog({ defaultCategory: ACCOUNT_CATEGORIES.asset });

    expect(wrapper.find('[data-testid="form-category"]').text()).toBe(ACCOUNT_CATEGORIES.asset);
  });

  it('opens on the type step with nothing selected again after a pick and a reopen', async () => {
    const wrapper = await mountDialog();

    await pickTile({ wrapper, category: ACCOUNT_CATEGORIES.creditCard });
    await wrapper.find('[data-testid="close"]').trigger('click');
    await wrapper.find('[data-testid="open"]').trigger('click');
    await flushPromises();

    expect(wrapper.find('[data-testid="account-form"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="account-category-general"]').exists()).toBe(true);
    expect(wrapper.find('[data-state="checked"]').exists()).toBe(false);
  });

  it('closes, completes the onboarding task and emits created once the account is created', async () => {
    const wrapper = await mountDialog();

    await pickTile({ wrapper, category: ACCOUNT_CATEGORIES.creditCard });
    await wrapper.find('[data-testid="submit"]').trigger('click');
    await flushPromises();

    expect(completeTask).toHaveBeenCalledWith('create-account');
    expect(wrapper.emitted('created')).toHaveLength(1);
    expect(wrapper.find('[data-testid="account-form"]').exists()).toBe(false);
  });
});
