import type { LoanApi } from '@/api/loans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import CategorySelectField from '@/components/fields/category-select-field.vue';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import DateField from '@/components/fields/date-field.vue';
import FormattedAmountField from '@/components/fields/formatted-amount-field.vue';
import InputField from '@/components/fields/input-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import TagSelectField from '@/components/fields/tag-select-field.vue';
import { RadioGroup } from '@/components/lib/ui/radio-group';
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
import { format } from 'date-fns';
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

const loanSecuredBy = ({
  securedByAccountId,
  fixedPrincipal = null,
}: {
  securedByAccountId: string | null;
  fixedPrincipal?: number | null;
}) =>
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
      fixedPrincipal,
      paymentDayOfMonth: null,
      lenderName: null,
      accountNumber: null,
      securedByAccountId,
      countPrincipalAsSpending: true,
      paymentTagIds: ['tag-a', 'tag-b'],
    },
  }) as unknown as LoanApi;

const mountForm = async ({
  securedByAccountId = null,
  fixedPrincipal = null,
  mode = 'edit',
  step,
}: {
  securedByAccountId?: string | null;
  fixedPrincipal?: number | null;
  mode?: 'create' | 'edit';
  step?: number;
}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  queryClient.setQueryData(VUE_QUERY_CACHE_KEYS.allAccounts, ACCOUNTS);

  const wrapper = mount(LoanForm, {
    props:
      mode === 'edit' ? { mode, initialLoan: loanSecuredBy({ securedByAccountId, fixedPrincipal }) } : { mode, step },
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
  // Create mode advances one step per submit and emits only from the last step.
  const submit = async () => {
    const before = wrapper.emitted('submit')?.length ?? 0;
    // Each submit lands well after the previous one, past the double-click cooldown.
    let clock = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1_000));
    for (let attempt = 0; attempt < 4 && (wrapper.emitted('submit')?.length ?? 0) === before; attempt += 1) {
      await wrapper.find('form').trigger('submit');
      await flushPromises();
    }
    now.mockRestore();
    return wrapper.emitted('submit')!.at(-1)![0] as Record<string, unknown>;
  };

  return { wrapper, collateralField, submit };
};

const fieldByLabel = ({ fields, label }: { fields: unknown[]; label: string }) =>
  (fields as VueWrapper[]).find((field) => (field.props() as { label?: string }).label === label)!;

const fillLoan = async ({
  wrapper,
  originalPrincipal = 2_000,
}: {
  wrapper: VueWrapper;
  originalPrincipal?: number | null;
}) => {
  const fill = ({ fields, label, value }: { fields: unknown[]; label: string; value: unknown }) =>
    fieldByLabel({ fields, label }).vm.$emit('update:modelValue', value);
  fill({ fields: wrapper.findAllComponents(InputField), label: 'forms.loan.nameLabel', value: 'Mortgage' });
  fill({ fields: wrapper.findAllComponents(InputField), label: 'forms.loan.interestRateLabel', value: 5 });
  fill({ fields: wrapper.findAllComponents(CurrencySelectField), label: 'forms.loan.currencyLabel', value: 'USD' });
  fill({
    fields: wrapper.findAllComponents(FormattedAmountField),
    label: 'forms.loan.originalPrincipalLabel',
    value: originalPrincipal,
  });
  fill({
    fields: wrapper.findAllComponents(FormattedAmountField),
    label: 'forms.loan.initialBalanceLabel',
    value: 1_000,
  });
  await flushPromises();
};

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

    await fillLoan({ wrapper });
    collateralField().vm.$emit('update:modelValue', ACCOUNTS[1]);
    await flushPromises();

    expect(await submit()).toMatchObject({ currencyCode: 'USD', initialBalance: 1_000, securedByAccountId: 'car' });
  });
});

describe('LoanForm steps', () => {
  it('stays on the first step until it is valid, then advances one step per submit', async () => {
    const { wrapper } = await mountForm({ mode: 'create' });

    await wrapper.find('form').trigger('submit');
    expect(wrapper.emitted('update:step')).toBeUndefined();

    fieldByLabel({ fields: wrapper.findAllComponents(InputField), label: 'forms.loan.nameLabel' }).vm.$emit(
      'update:modelValue',
      'Mortgage',
    );
    await flushPromises();
    await wrapper.find('form').trigger('submit');
    expect(wrapper.emitted('update:step')).toEqual([[2]]);
    expect(wrapper.emitted('submit')).toBeUndefined();
  });

  it('ignores a repeated submit inside the cooldown after a step change', async () => {
    const { wrapper } = await mountForm({ mode: 'create' });
    await fillLoan({ wrapper });

    // Vue drops events stamped before their handler was attached, so the fake clock starts after the real now.
    const start = Date.now() + 1_000;
    let clock = start;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const submitAt = async (offset: number) => {
      clock = start + offset;
      await wrapper.find('form').trigger('submit');
      await flushPromises();
    };

    await submitAt(0);
    await submitAt(0);
    expect(wrapper.emitted('update:step')).toEqual([[2]]);

    await submitAt(500);
    await submitAt(1_000);
    expect(wrapper.emitted('update:step')).toEqual([[2], [3], [4]]);

    await submitAt(1_499);
    expect(wrapper.emitted('submit')).toBeUndefined();
    await submitAt(1_500);
    expect(wrapper.emitted('submit')).toHaveLength(1);
    now.mockRestore();
  });

  it('jumps back to the first invalid step instead of submitting from the last one', async () => {
    const { wrapper } = await mountForm({ mode: 'create', step: 4 });
    await fillLoan({ wrapper, originalPrincipal: null });

    await wrapper.find('form').trigger('submit');
    expect(wrapper.emitted('update:step')).toEqual([[2]]);
    expect(wrapper.emitted('submit')).toBeUndefined();
  });

  it('stays on the amount step until the principal is set', async () => {
    const { wrapper } = await mountForm({ mode: 'create', step: 2 });
    await fillLoan({ wrapper, originalPrincipal: null });

    await wrapper.find('form').trigger('submit');
    expect(wrapper.emitted('update:step')).toBeUndefined();

    await fillLoan({ wrapper });
    await wrapper.find('form').trigger('submit');
    expect(wrapper.emitted('update:step')).toEqual([[3]]);
  });
});

describe('LoanForm balance as-of date', () => {
  const asOfField = ({ wrapper }: { wrapper: VueWrapper }) =>
    fieldByLabel({ fields: wrapper.findAllComponents(DateField), label: 'forms.loan.balanceAsOfLabel' });

  it('re-anchors on a date-only change by resending the unchanged balance, and sends nothing when untouched', async () => {
    const { wrapper, submit } = await mountForm({});

    const untouched = await submit();
    expect(untouched).not.toHaveProperty('currentBalance');
    expect(untouched).not.toHaveProperty('currentBalanceAsOf');

    asOfField({ wrapper }).vm.$emit('update:modelValue', new Date(2025, 0, 15));
    await flushPromises();
    expect(await submit()).toMatchObject({ currentBalance: 1_000, currentBalanceAsOf: '2025-01-15' });
  });

  it('dates an amount-only change today', async () => {
    const { wrapper, submit } = await mountForm({});

    fieldByLabel({
      fields: wrapper.findAllComponents(FormattedAmountField),
      label: 'forms.loan.currentBalanceLabel',
    }).vm.$emit('update:modelValue', 900);
    await flushPromises();

    expect(await submit()).toMatchObject({
      currentBalance: 900,
      currentBalanceAsOf: format(new Date(), 'yyyy-MM-dd'),
    });
  });
});

describe('LoanForm countPrincipalAsSpending', () => {
  it('leaves an untouched setting out of the edit payload and sends a changed one', async () => {
    const { wrapper, submit } = await mountForm({});

    expect(await submit()).not.toHaveProperty('countPrincipalAsSpending');

    wrapper.findComponent(RadioGroup).vm.$emit('update:modelValue', 'interest');
    await flushPromises();
    expect(await submit()).toHaveProperty('countPrincipalAsSpending', false);
  });
});

describe('LoanForm paymentTagIds', () => {
  const pickTags = async ({ wrapper, ids }: { wrapper: VueWrapper; ids: string[] }) => {
    wrapper.findComponent(TagSelectField).vm.$emit('update:modelValue', ids);
    await flushPromises();
  };

  it('sends the edit list only when the set of tags changed', async () => {
    const { wrapper, submit } = await mountForm({});

    expect(await submit()).not.toHaveProperty('paymentTagIds');

    await pickTags({ wrapper, ids: ['tag-b', 'tag-a'] });
    expect(await submit()).not.toHaveProperty('paymentTagIds');

    await pickTags({ wrapper, ids: ['tag-a'] });
    expect(await submit()).toHaveProperty('paymentTagIds', ['tag-a']);

    await pickTags({ wrapper, ids: [] });
    expect(await submit()).toHaveProperty('paymentTagIds', []);
  });

  // One submit per mount: create mode's double-submit cooldown swallows a second one.
  it('sends the picked tags, or none, when creating a loan', async () => {
    const untouched = await mountForm({ mode: 'create' });
    await fillLoan({ wrapper: untouched.wrapper });
    expect(await untouched.submit()).toHaveProperty('paymentTagIds', []);

    const picked = await mountForm({ mode: 'create' });
    await fillLoan({ wrapper: picked.wrapper });
    await pickTags({ wrapper: picked.wrapper, ids: ['tag-a'] });
    expect(await picked.submit()).toHaveProperty('paymentTagIds', ['tag-a']);
  });
});

describe('LoanForm defaultCategoryId', () => {
  const pickCategory = async ({ wrapper, id }: { wrapper: VueWrapper; id: string | null }) => {
    wrapper.findComponent(CategorySelectField).vm.$emit('update:model-value', id ? { id } : null);
    await flushPromises();
  };

  it('sends the edit value only when it changed', async () => {
    const { wrapper, submit } = await mountForm({});

    expect(await submit()).not.toHaveProperty('defaultCategoryId');

    await pickCategory({ wrapper, id: 'cat-a' });
    expect(await submit()).toHaveProperty('defaultCategoryId', 'cat-a');

    await pickCategory({ wrapper, id: null });
    expect(await submit()).not.toHaveProperty('defaultCategoryId');
  });

  it('sends the picked category, or null, when creating a loan', async () => {
    const untouched = await mountForm({ mode: 'create' });
    await fillLoan({ wrapper: untouched.wrapper });
    expect(await untouched.submit()).toHaveProperty('defaultCategoryId', null);

    const picked = await mountForm({ mode: 'create' });
    await fillLoan({ wrapper: picked.wrapper });
    await pickCategory({ wrapper: picked.wrapper, id: 'cat-a' });
    expect(await picked.submit()).toHaveProperty('defaultCategoryId', 'cat-a');
  });
});

describe('LoanForm fixedPrincipal', () => {
  const fixedPrincipalField = ({ wrapper }: { wrapper: VueWrapper }) =>
    fieldByLabel({ fields: wrapper.findAllComponents(InputField), label: 'forms.loan.fixedPrincipalLabel' });

  it('sends the fixed principal when creating a loan', async () => {
    const { wrapper, submit } = await mountForm({ mode: 'create' });

    await fillLoan({ wrapper });
    fixedPrincipalField({ wrapper }).vm.$emit('update:modelValue', 150);
    await flushPromises();
    expect(await submit()).toHaveProperty('fixedPrincipal', 150);
  });

  it('sends the saved, changed and cleared fixed principal on edit', async () => {
    const { wrapper, submit } = await mountForm({ fixedPrincipal: 150 });

    expect(await submit()).toHaveProperty('fixedPrincipal', 150);

    fixedPrincipalField({ wrapper }).vm.$emit('update:modelValue', 200);
    await flushPromises();
    expect(await submit()).toHaveProperty('fixedPrincipal', 200);

    fixedPrincipalField({ wrapper }).vm.$emit('update:modelValue', '');
    await flushPromises();
    expect(await submit()).toHaveProperty('fixedPrincipal', null);
  });
});
