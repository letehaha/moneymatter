import type { LoanApi } from '@/api/loans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import FormattedAmountField from '@/components/fields/formatted-amount-field.vue';
import InputField from '@/components/fields/input-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Checkbox } from '@/components/lib/ui/checkbox';
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  type AccountModel,
  LOAN_TYPE,
  SHARE_PERMISSIONS,
} from '@bt/shared/types';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import * as dataMocks from '@tests/mocks';
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import LoanForm from './loan-form.vue';

vi.mock('@/api/user-settings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getUserSettings: vi.fn().mockResolvedValue({}),
}));

const account = ({ id, ...overrides }: { id: string } & Partial<Omit<AccountModel, 'id'>>) =>
  ({
    ...dataMocks.ACCOUNTS[0]!,
    name: id,
    accountCategory: ACCOUNT_CATEGORIES.asset,
    ...overrides,
    id,
  }) as unknown as AccountModel;

const ACCOUNTS = [
  account({ id: 'flat' }),
  account({ id: 'car', accountCategory: ACCOUNT_CATEGORIES.vehicle }),
  account({ id: 'cash', accountCategory: ACCOUNT_CATEGORIES.cash }),
  account({ id: 'archived-flat', status: ACCOUNT_STATUSES.archived }),
  account({ id: 'archived-linked', status: ACCOUNT_STATUSES.archived }),
  account({
    id: 'shared-flat',
    share: { isOwner: false, permission: SHARE_PERMISSIONS.manage } as AccountModel['share'],
  }),
];

const loanSecuredBy = ({ securedByAccountId }: { securedByAccountId: string | null }) =>
  ({
    id: 'loan',
    name: 'Mortgage',
    currencyCode: 'USD',
    currentBalance: -1_000,
    loanDetails: {
      loanType: LOAN_TYPE.mortgage,
      originalPrincipal: 2_000,
      interestRate: 5,
      termMonths: 120,
      startDate: '2020-01-01',
      minPayment: null,
      plannedPayment: null,
      paymentDayOfMonth: null,
      lenderName: null,
      accountNumber: null,
      securedByAccountId,
      countPrincipalAsSpending: true,
    },
  }) as unknown as LoanApi;

const mountForm = async ({
  securedByAccountId = null,
  mode = 'edit',
}: {
  securedByAccountId?: string | null;
  mode?: 'create' | 'edit';
}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  queryClient.setQueryData(VUE_QUERY_CACHE_KEYS.allAccounts, ACCOUNTS);

  const wrapper = mount(LoanForm, {
    props: mode === 'edit' ? { mode, initialLoan: loanSecuredBy({ securedByAccountId }) } : { mode },
    global: {
      stubs: { DesktopOnlyTooltip: true },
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
        createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } }),
      ],
    },
  });
  await flushPromises();

  const collateralField = () =>
    fieldByLabel({ fields: wrapper.findAllComponents(SelectField), label: 'forms.loan.securedByLabel' });
  const submit = async () => {
    await wrapper.find('form').trigger('submit');
    return wrapper.emitted('submit')!.at(-1)![0] as Record<string, unknown>;
  };

  return { wrapper, collateralField, submit };
};

const fieldByLabel = ({ fields, label }: { fields: unknown[]; label: string }) =>
  (fields as VueWrapper[]).find((field) => (field.props() as { label?: string }).label === label)!;

const optionIds = ({ field }: { field: VueWrapper }) =>
  (field.props() as { values: AccountModel[] }).values.map(({ id }) => id);

describe('LoanForm collateral', () => {
  it('offers own active assets and vehicles, plus the archived one already linked', async () => {
    const { collateralField } = await mountForm({ securedByAccountId: 'archived-linked' });

    expect(optionIds({ field: collateralField() })).toEqual(['flat', 'car', 'archived-linked']);
  });

  it.each([null, 'flat', 'gone'])(
    'leaves an untouched link (%s) out of the edit payload',
    async (securedByAccountId) => {
      const { submit } = await mountForm({ securedByAccountId });

      expect(await submit()).not.toHaveProperty('securedByAccountId');
    },
  );

  it('sends null when the link is cleared and the id when another is picked', async () => {
    const { collateralField, submit } = await mountForm({ securedByAccountId: 'flat' });

    collateralField().vm.$emit('update:modelValue', null);
    await flushPromises();
    expect(await submit()).toHaveProperty('securedByAccountId', null);

    collateralField().vm.$emit('update:modelValue', ACCOUNTS[1]);
    await flushPromises();
    expect(await submit()).toHaveProperty('securedByAccountId', 'car');
  });

  it('sends the picked collateral when creating a loan', async () => {
    const { wrapper, collateralField, submit } = await mountForm({ mode: 'create' });

    const fill = ({ fields, label, value }: { fields: unknown[]; label: string; value: unknown }) =>
      fieldByLabel({ fields, label }).vm.$emit('update:modelValue', value);
    fill({ fields: wrapper.findAllComponents(InputField), label: 'forms.loan.nameLabel', value: 'Mortgage' });
    fill({ fields: wrapper.findAllComponents(InputField), label: 'forms.loan.interestRateLabel', value: 5 });
    fill({ fields: wrapper.findAllComponents(CurrencySelectField), label: 'forms.loan.currencyLabel', value: 'USD' });
    fill({
      fields: wrapper.findAllComponents(FormattedAmountField),
      label: 'forms.loan.originalPrincipalLabel',
      value: 2_000,
    });
    fill({
      fields: wrapper.findAllComponents(FormattedAmountField),
      label: 'forms.loan.initialBalanceLabel',
      value: 1_000,
    });
    collateralField().vm.$emit('update:modelValue', ACCOUNTS[1]);
    await flushPromises();

    expect(await submit()).toMatchObject({ currencyCode: 'USD', initialBalance: 1_000, securedByAccountId: 'car' });
  });
});

describe('LoanForm countPrincipalAsSpending', () => {
  it('leaves an untouched setting out of the edit payload and sends a changed one', async () => {
    const { wrapper, submit } = await mountForm({});

    expect(await submit()).not.toHaveProperty('countPrincipalAsSpending');

    wrapper.findComponent(Checkbox).vm.$emit('update:modelValue', false);
    await flushPromises();
    expect(await submit()).toHaveProperty('countPrincipalAsSpending', false);
  });
});
