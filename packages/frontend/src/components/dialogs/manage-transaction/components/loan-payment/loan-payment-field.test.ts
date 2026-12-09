import { ACCOUNT_CATEGORIES, type AccountModel } from '@bt/shared/types';
import { createTestingPinia } from '@pinia/testing';
import { VueQueryPlugin } from '@tanstack/vue-query';
import { getUah2Account, getUahAccount } from '@tests/mocks';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';

import { FORM_TYPES, type UI_FORM_STRUCT } from '../../types';
import LoanPaymentField from './loan-payment-field.vue';

const i18n = createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } });

const cashAccount = getUahAccount() as AccountModel;
const loanAccount = getUah2Account({ accountCategory: ACCOUNT_CATEGORIES.loan, name: 'Mortgage' }) as AccountModel;

const buildForm = (overrides: Partial<UI_FORM_STRUCT> = {}) =>
  ({
    type: FORM_TYPES.expense,
    amount: 1000,
    account: cashAccount,
    time: new Date('2026-01-15T12:00:00Z'),
    ...overrides,
  }) as UI_FORM_STRUCT;

const mountField = ({ form }: { form: UI_FORM_STRUCT }) =>
  mount(LoanPaymentField, {
    props: { form, loanAccounts: [loanAccount], storedLoanLeg: null },
    global: { plugins: [i18n, createTestingPinia(), VueQueryPlugin] },
  });

describe('LoanPaymentField', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  it('renders nothing while no loan is set', () => {
    const wrapper = mountField({ form: buildForm() });
    expect(wrapper.find('[data-test="loan-payment-card"]').exists()).toBe(false);
    expect(wrapper.find('[data-test="loan-payment-removed"]').exists()).toBe(false);
  });

  it('shows the card of a prefilled loan payment', () => {
    const wrapper = mountField({
      form: buildForm({ loanAccount, loanPrincipal: 800, loanInterest: 150, countPrincipalAsSpending: false }),
    });
    const card = wrapper.find('[data-test="loan-payment-card"]');
    expect(card.exists()).toBe(true);
    expect(card.text()).toContain('Mortgage');
  });

  it('restores the removed loan values through Undo', async () => {
    const applied = { loanAccount, loanPrincipal: 800, loanInterest: 150, countPrincipalAsSpending: false };
    const wrapper = mountField({ form: buildForm(applied) });

    await wrapper.find('[data-test="loan-payment-card"] button[aria-label]').trigger('click');
    expect(wrapper.emitted('remove')).toHaveLength(1);

    await wrapper.setProps({ form: buildForm({ loanAccount: null, isLoanLinkRemoved: true }) });
    const placeholder = wrapper.find('[data-test="loan-payment-removed"]');
    expect(placeholder.exists()).toBe(true);

    await placeholder.find('button').trigger('click');
    expect(wrapper.emitted('apply')).toEqual([[applied]]);
  });
});
