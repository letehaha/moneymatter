import { ACCOUNT_TYPES, type AccountModel } from '@bt/shared/types';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { createI18n } from 'vue-i18n';

import AccountSelectField from './account-select-field.vue';

const Passthrough = defineComponent({
  setup:
    (_, { slots }) =>
    () =>
      h('div', slots.default?.()),
});
const SelectStub = defineComponent({
  props: ['modelValue', 'disabled'],
  emits: ['update:modelValue', 'update:open'],
  setup:
    (_, { slots }) =>
    () =>
      h('div', slots.default?.()),
});
const SelectItemStub = defineComponent({
  props: { value: String, disabled: Boolean },
  setup:
    (props, { slots }) =>
    () =>
      h('div', { 'data-item': props.value, 'data-disabled': String(props.disabled) }, slots.default?.()),
});

const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: {} }, missingWarn: false, fallbackWarn: false });

const makeAccount = (overrides: Partial<AccountModel>) =>
  ({ name: overrides.id, currencyCode: 'USD', externalId: null, bankSeamAt: null, ...overrides }) as AccountModel;

const manual = makeAccount({ id: 'manual' as AccountModel['id'], type: ACCOUNT_TYPES.system });
const linkedBank = makeAccount({
  id: 'linked-bank' as AccountModel['id'],
  type: ACCOUNT_TYPES.monobank,
  externalId: 'ext-1' as AccountModel['externalId'],
  bankSeamAt: '2026-11-05T00:00:00.000Z',
});
const pendingBank = makeAccount({
  id: 'pending-bank' as AccountModel['id'],
  type: ACCOUNT_TYPES.enableBanking,
  externalId: 'ext-2' as AccountModel['externalId'],
});
const euroBank = makeAccount({
  id: 'euro-bank' as AccountModel['id'],
  type: ACCOUNT_TYPES.monobank,
  externalId: 'ext-3' as AccountModel['externalId'],
  currencyCode: 'EUR',
});

describe('AccountSelectField', () => {
  it('offers bank accounts with and without a link day, and disables one in another currency', async () => {
    const wrapper = mount(AccountSelectField, {
      props: { modelValue: null, accounts: [manual, linkedBank, pendingBank, euroBank], detectedCurrency: 'USD' },
      global: {
        plugins: [i18n],
        stubs: {
          AccountLogo: true,
          CurrencyChip: true,
          InputField: true,
          Button: true,
          Select: SelectStub,
          SelectTrigger: Passthrough,
          SelectValue: Passthrough,
          SelectContent: Passthrough,
          SelectGroup: Passthrough,
          SelectLabel: Passthrough,
          SelectSeparator: Passthrough,
          SelectItem: SelectItemStub,
        },
      },
    });

    const disabledById = Object.fromEntries(
      wrapper.findAll('[data-item]').map((item) => [item.attributes('data-item'), item.attributes('data-disabled')]),
    );
    expect(disabledById).toEqual({
      manual: 'false',
      'linked-bank': 'false',
      'pending-bank': 'false',
      'euro-bank': 'true',
    });

    const select = wrapper.findComponent(SelectStub);
    select.vm.$emit('update:modelValue', 'pending-bank');
    select.vm.$emit('update:modelValue', 'linked-bank');
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:modelValue')).toEqual([[pendingBank], [linkedBank]]);
  });
});
