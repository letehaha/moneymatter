import * as api from '@/api';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import AccountCategoryPicker from '@/components/common/account-category-picker.vue';
import type { LogoSelection } from '@/components/common/logo-selection';
import LogoSquareField from '@/components/common/logo-square-field.vue';
import AccountCategoryField from '@/components/fields/account-category-field.vue';
import DateField from '@/components/fields/date-field.vue';
import * as Select from '@/components/lib/ui/select';
import { registerCurrencyDecimals, resetCurrencyDecimals } from '@/js/helpers/currency-decimals';
import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import * as dataMocks from '@tests/mocks';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';

import CreateAccountForm from './create-account-form.vue';

vi.mock('@/api', async (importOriginal) => {
  const original = await importOriginal<typeof api>();
  return {
    ...original,
    createAccount: vi.fn().mockResolvedValue({}),
  };
});

vi.mock('@/lib/posthog', () => ({
  trackAnalyticsEvent: vi.fn(),
}));

const i18n = createI18n({
  legacy: false,
  locale: 'en',
  missingWarn: false,
  fallbackWarn: false,
  messages: { en: {} },
});

const createTestRouter = () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: { template: '<div />' } },
      { path: '/accounts/create', name: 'accounts-create', component: { template: '<div />' } },
    ],
  });
  router.push({ path: '/accounts/create' });
  return router;
};

const mountComponent = async ({ defaultCategory }: { defaultCategory?: ACCOUNT_CATEGORIES } = {}) => {
  const router = createTestRouter();
  await router.isReady();

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const wrapper = mount(CreateAccountForm, {
    props: { defaultCategory },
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
        [VueQueryPlugin, { queryClient }],
        router,
        i18n,
      ],
    },
  });

  return { wrapper, queryClient };
};

// Helper to simulate typing in a number input by dispatching a raw input event,
// matching the pattern from input-field.test.ts
const simulateNumberInput = async ({
  wrapper,
  input,
  value,
}: {
  wrapper: Awaited<ReturnType<typeof mountComponent>>['wrapper'];
  input: ReturnType<ReturnType<typeof mount>['find']>;
  value: string;
}) => {
  const inputEl = input.element as HTMLInputElement;
  inputEl.value = value;
  inputEl.dispatchEvent(new Event('input', { bubbles: true }));
  await wrapper.vm.$nextTick();
};

const submitForm = async ({ wrapper }: { wrapper: Awaited<ReturnType<typeof mountComponent>>['wrapper'] }) => {
  await wrapper.find('form').trigger('submit');
  await wrapper.vm.$nextTick();
  // Let the microtask queue flush (stubbed action resolves immediately)
  await vi.waitFor(() => {
    const submitBtn = wrapper.find('button[type="submit"]');
    expect(submitBtn.attributes('disabled')).toBeUndefined();
  });
};

const pickLogo = async ({
  wrapper,
  selection,
}: {
  wrapper: Awaited<ReturnType<typeof mountComponent>>['wrapper'];
  selection: LogoSelection;
}) => {
  wrapper.findComponent(LogoSquareField).vm.$emit('update:modelValue', selection);
  await wrapper.vm.$nextTick();
};

const openPurchaseSection = async ({ wrapper }: { wrapper: Awaited<ReturnType<typeof mountComponent>>['wrapper'] }) => {
  const trigger = wrapper
    .findAll('button')
    .find((button) => button.text().includes('forms.assetPurchase.sectionTitle'));
  await trigger!.trigger('click');
  await flushPromises();
};

const pickCategory = async ({
  wrapper,
  category,
}: {
  wrapper: Awaited<ReturnType<typeof mountComponent>>['wrapper'];
  category: ACCOUNT_CATEGORIES;
}) => {
  wrapper.findComponent(AccountCategoryField).vm.$emit('update:modelValue', category);
  await wrapper.vm.$nextTick();
};

const createAccountMock = vi.mocked(api.createAccount);

describe('CreateAccountForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    createAccountMock.mockResolvedValue({} as Awaited<ReturnType<typeof api.createAccount>>);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    resetCurrencyDecimals();
  });

  describe('1. User enters data — API is called with expected payload', () => {
    it('sends initialBalance and creditLimit as numbers in the payload', async () => {
      const { wrapper } = await mountComponent();

      // Fill name
      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('My Savings');

      // Fill initialBalance (first number input)
      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      await simulateNumberInput({ wrapper, input: numberInputs[0]!, value: '250.50' });

      // Fill creditLimit (second number input)
      await simulateNumberInput({ wrapper, input: numberInputs[1]!, value: '1000' });

      await submitForm({ wrapper });

      expect(createAccountMock).toHaveBeenCalledTimes(1);
      const payload = createAccountMock.mock.calls[0]![0];

      expect(payload).toEqual(
        expect.objectContaining({
          name: 'My Savings',
          initialBalance: 250.5,
          creditLimit: 1000,
          accountCategory: ACCOUNT_CATEGORIES.general,
          currencyCode: expect.any(String),
        }),
      );
      expect(typeof payload.initialBalance).toBe('number');
      expect(typeof payload.creditLimit).toBe('number');
    });

    it('sends default 0 values when number fields are untouched', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Default Account');

      await submitForm({ wrapper });

      expect(createAccountMock).toHaveBeenCalledTimes(1);
      const payload = createAccountMock.mock.calls[0]![0];

      expect(payload.initialBalance).toBe(0);
      expect(typeof payload.initialBalance).toBe('number');
      expect(payload.creditLimit).toBe(0);
      expect(typeof payload.creditLimit).toBe('number');
    });
  });

  describe('1a. Name is required', () => {
    it.each(['', '   '])('does not call the API when name is %j', async (name) => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue(name);

      await submitForm({ wrapper });

      expect(createAccountMock).not.toHaveBeenCalled();
    });
  });

  describe('2. User enters edge-case data — API is still called as-is', () => {
    it('sends negative initialBalance without blocking', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Test Account');

      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      await simulateNumberInput({ wrapper, input: numberInputs[0]!, value: '-500' });

      await submitForm({ wrapper });

      expect(createAccountMock).toHaveBeenCalledTimes(1);
      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload.initialBalance).toBe(-500);
    });

    it('sends very large numbers without blocking', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Big Balance');

      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      await simulateNumberInput({ wrapper, input: numberInputs[0]!, value: '99999999.99' });

      await submitForm({ wrapper });

      expect(createAccountMock).toHaveBeenCalledTimes(1);
      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload.initialBalance).toBe(99999999.99);
      expect(typeof payload.initialBalance).toBe('number');
    });
  });

  describe('3. The defaultCategory prop prefills the account category', () => {
    it('defaults to "general" when no category is passed', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Test');

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload.accountCategory).toBe(ACCOUNT_CATEGORIES.general);
    });

    it('prefills with "saving" when defaultCategory is saving', async () => {
      const { wrapper } = await mountComponent({ defaultCategory: ACCOUNT_CATEGORIES.saving });

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Savings Account');

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload.accountCategory).toBe(ACCOUNT_CATEGORIES.saving);
    });

    it('prefills with "creditCard" when defaultCategory is creditCard', async () => {
      const { wrapper } = await mountComponent({ defaultCategory: ACCOUNT_CATEGORIES.creditCard });

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('My Credit Card');

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload.accountCategory).toBe(ACCOUNT_CATEGORIES.creditCard);
    });

    it('falls back to "general" for a category that has its own creation flow', async () => {
      const { wrapper } = await mountComponent({ defaultCategory: ACCOUNT_CATEGORIES.vehicle });

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Car');

      await submitForm({ wrapper });

      expect(createAccountMock.mock.calls[0]![0].accountCategory).toBe(ACCOUNT_CATEGORIES.general);
    });
  });

  describe('4. Changing currency in the select updates the payload', () => {
    it('defaults to the base currency code', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Test');

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      // Base currency from mocks is UAH
      expect(payload.currencyCode).toBe(dataMocks.USER_BASE_CURRENCY.currencyCode);
    });

    it('updates currencyCode in payload when a different currency is selected', async () => {
      const { wrapper } = await mountComponent();

      // The currency Select uses a portal for its dropdown, which doesn't render
      // in jsdom. Instead, emit the update directly on the Select component.
      // The first Select.Select is the currency dropdown (see template order).
      const selectComponents = wrapper.findAllComponents(Select.Select);
      const currencySelect = selectComponents[0];

      const eurCurrency = dataMocks.USER_CURRENCIES.find((c) => c.currency!.code === 'EUR');
      currencySelect!.vm.$emit('update:modelValue', eurCurrency!.currencyCode);
      await wrapper.vm.$nextTick();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('EUR Account');

      await submitForm({ wrapper });

      expect(createAccountMock).toHaveBeenCalledTimes(1);
      const payload = createAccountMock.mock.calls[0]![0];

      expect(payload.currencyCode).toBe(eurCurrency!.currencyCode);
    });
  });

  describe('5. Accounts and analytics are refetched after creation', () => {
    it('invalidates all transactionChange queries after successful creation', async () => {
      const { wrapper, queryClient } = await mountComponent();
      const invalidateQueriesSpy = vi.spyOn(queryClient, 'invalidateQueries');

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Test');

      await submitForm({ wrapper });

      expect(invalidateQueriesSpy).toHaveBeenCalledWith({
        predicate: expect.any(Function),
      });

      // Verify the predicate matches transactionChange queries
      const { predicate } = invalidateQueriesSpy.mock.calls[0]![0] as { predicate: (query: unknown) => boolean };

      // Should match queries containing transactionChange (accounts, analytics, balance trend, etc.)
      expect(predicate({ queryKey: VUE_QUERY_CACHE_KEYS.allAccounts })).toBe(true);
      expect(predicate({ queryKey: VUE_QUERY_CACHE_KEYS.widgetBalanceTrend })).toBe(true);
      expect(predicate({ queryKey: VUE_QUERY_CACHE_KEYS.analyticsBalanceHistoryTrend })).toBe(true);

      // Should NOT match queries without transactionChange
      expect(predicate({ queryKey: VUE_QUERY_CACHE_KEYS.exchangeRates })).toBe(false);
      expect(predicate({ queryKey: VUE_QUERY_CACHE_KEYS.portfoliosList })).toBe(false);
    });
  });

  describe('6. Double-submit guard', () => {
    it('does not call createAccount again when Enter is pressed during loading', async () => {
      // Make createAccount return a promise that never resolves during the test
      let resolveCreateAccount: (value: Awaited<ReturnType<typeof api.createAccount>>) => void;
      createAccountMock.mockReturnValue(
        new Promise((resolve) => {
          resolveCreateAccount = resolve;
        }) as Promise<Awaited<ReturnType<typeof api.createAccount>>>,
      );

      const { wrapper } = await mountComponent();
      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Test');

      // First submit
      await wrapper.find('form').trigger('submit');
      await wrapper.vm.$nextTick();

      expect(createAccountMock).toHaveBeenCalledTimes(1);

      // Second submit (simulating Enter key during loading)
      await wrapper.find('form').trigger('submit');
      await wrapper.vm.$nextTick();

      // Should still be only 1 call
      expect(createAccountMock).toHaveBeenCalledTimes(1);

      // Clean up: resolve the pending promise to avoid unhandled rejection
      resolveCreateAccount!({} as Awaited<ReturnType<typeof api.createAccount>>);
    });
  });

  describe('7. Logo picker shapes the payload', () => {
    it('omits every logo key when the picker is untouched', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('No Logo Account');

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      // Present-null keys would stamp logoSource 'manual' on every new account.
      expect(payload).not.toHaveProperty('logoDomain');
      expect(payload).not.toHaveProperty('logoInitials');
      expect(payload).not.toHaveProperty('logoColor');
    });

    it('sends logoDomain when a brand is picked', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Monobank');
      await pickLogo({ wrapper, selection: { kind: 'brand', domain: 'monobank.ua' } });

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload).toEqual(expect.objectContaining({ logoDomain: 'monobank.ua' }));
      expect(payload).not.toHaveProperty('logoInitials');
      expect(payload).not.toHaveProperty('logoColor');
    });

    it('sends logoInitials and logoColor when a monogram is picked', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('My Savings');
      await pickLogo({ wrapper, selection: { kind: 'monogram', initials: 'MS', color: '#7355be' } });

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload).toEqual(expect.objectContaining({ logoInitials: 'MS', logoColor: '#7355be' }));
      expect(payload).not.toHaveProperty('logoDomain');
    });
  });

  describe('8. External URL field', () => {
    it('omits externalUrl from the payload when left blank', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Plain Checking');

      const urlInput = wrapper.find<HTMLInputElement>('input[type="url"]');
      await urlInput.setValue('   ');

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload).not.toHaveProperty('externalUrl');
    });

    it('trims and sends externalUrl when a valid URL is entered', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Chase Checking');

      const urlInput = wrapper.find<HTMLInputElement>('input[type="url"]');
      await urlInput.setValue('  https://www.chase.com  ');

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload).toEqual(expect.objectContaining({ externalUrl: 'https://www.chase.com' }));
    });

    it('blocks submit when an invalid externalUrl scheme is entered', async () => {
      const { wrapper } = await mountComponent();

      const nameInput = wrapper.find<HTMLInputElement>('input:not([type="number"])');
      await nameInput.setValue('Unsafe URL Account');

      const urlInput = wrapper.find<HTMLInputElement>('input[type="url"]');
      await urlInput.setValue('javascript:alert(1)');

      await wrapper.find('form').trigger('submit');
      await wrapper.vm.$nextTick();

      expect(createAccountMock).not.toHaveBeenCalled();
    });
  });

  describe('9. Value-tracked categories', () => {
    it('sends the current value, the as-of day and no cash-only fields', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 10, 29, 23, 59));
      const { wrapper } = await mountComponent({ defaultCategory: ACCOUNT_CATEGORIES.asset });

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Flat');
      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      expect(numberInputs).toHaveLength(1);
      await simulateNumberInput({ wrapper, input: numberInputs[0]!, value: '120000' });

      await submitForm({ wrapper });

      expect(createAccountMock.mock.calls[0]![0]).toEqual(
        expect.objectContaining({
          accountCategory: ACCOUNT_CATEGORIES.asset,
          initialBalance: 120000,
          creditLimit: 0,
          defaultPaymentType: null,
          valueAsOf: '2026-11-29',
        }),
      );
    });

    it('drops a credit limit typed before switching to a value-tracked category', async () => {
      const { wrapper } = await mountComponent();

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Flat');
      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      await simulateNumberInput({ wrapper, input: numberInputs[1]!, value: '1000' });

      const categoryField = wrapper.find('[data-testid="account-category-field"]');
      await categoryField.trigger('click');
      await flushPromises();
      wrapper
        .findComponent(AccountCategoryPicker)
        .find(`[data-testid="account-category-${ACCOUNT_CATEGORIES.asset}"]`)
        .element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await flushPromises();
      expect(categoryField.attributes('aria-expanded')).toBe('false');

      await submitForm({ wrapper });

      expect(createAccountMock.mock.calls[0]![0]).toEqual(
        expect.objectContaining({ accountCategory: ACCOUNT_CATEGORIES.asset, creditLimit: 0 }),
      );
    });

    it('sends the purchase details typed in the purchase section, nulls for the empty ones', async () => {
      const { wrapper } = await mountComponent({ defaultCategory: ACCOUNT_CATEGORIES.asset });

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Flat');
      await openPurchaseSection({ wrapper });
      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      expect(numberInputs).toHaveLength(3);
      await simulateNumberInput({ wrapper, input: numberInputs[1]!, value: '95000' });

      await submitForm({ wrapper });

      expect(createAccountMock.mock.calls[0]![0]).toEqual(
        expect.objectContaining({ purchasePrice: 95000, otherPurchaseCosts: null, purchaseDate: null }),
      );
    });

    it('sends the picked purchase date as yyyy-MM-dd', async () => {
      const { wrapper } = await mountComponent({ defaultCategory: ACCOUNT_CATEGORIES.asset });

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Flat');
      await openPurchaseSection({ wrapper });
      wrapper
        .findAllComponents(DateField)
        .at(-1)!
        .vm.$emit('update:modelValue', new Date(2024, 4, 10));
      await wrapper.vm.$nextTick();

      await submitForm({ wrapper });

      expect(createAccountMock.mock.calls[0]![0]).toEqual(expect.objectContaining({ purchaseDate: '2024-05-10' }));
    });

    it('drops purchase details typed before switching back to a cash category', async () => {
      const { wrapper } = await mountComponent({ defaultCategory: ACCOUNT_CATEGORIES.asset });

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Flat');
      await openPurchaseSection({ wrapper });
      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      await simulateNumberInput({ wrapper, input: numberInputs[1]!, value: '95000' });
      wrapper
        .findAllComponents(DateField)
        .at(-1)!
        .vm.$emit('update:modelValue', new Date(2024, 4, 10));
      await pickCategory({ wrapper, category: ACCOUNT_CATEGORIES.general });

      await submitForm({ wrapper });

      const payload = createAccountMock.mock.calls[0]![0];
      expect(payload.accountCategory).toBe(ACCOUNT_CATEGORIES.general);
      expect(payload).not.toHaveProperty('purchasePrice');
      expect(payload).not.toHaveProperty('purchaseDate');
    });

    it('does not let a hidden credit limit block the submit', async () => {
      const { wrapper } = await mountComponent();

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Flat');
      const numberInputs = wrapper.findAll<HTMLInputElement>('input[type="number"]');
      await simulateNumberInput({ wrapper, input: numberInputs[1]!, value: '10.5' });
      await pickCategory({ wrapper, category: ACCOUNT_CATEGORIES.asset });
      // A currency with fewer decimals than the typed limit makes the limit invalid.
      registerCurrencyDecimals({ entries: [{ code: dataMocks.USER_BASE_CURRENCY.currencyCode, decimals: 0 }] });

      await submitForm({ wrapper });

      expect(createAccountMock).toHaveBeenCalledTimes(1);
    });

    it('sends no valueAsOf for a cash category', async () => {
      const { wrapper } = await mountComponent();

      await wrapper.find<HTMLInputElement>('input:not([type="number"])').setValue('Checking');

      await submitForm({ wrapper });

      expect(createAccountMock.mock.calls[0]![0]).not.toHaveProperty('valueAsOf');
      expect(createAccountMock.mock.calls[0]![0]).not.toHaveProperty('purchasePrice');
    });
  });
});
