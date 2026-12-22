import { toDayKey } from '@/common/utils/date';
import calendarEn from '@/i18n/locales/chunks/en/pages/calendar.json';
import { ACCOUNT_TYPES } from '@bt/shared/types';
import { type VueWrapper, flushPromises, mount } from '@vue/test-utils';
import { addDays, subDays } from 'date-fns';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import type { CalendarConfirmation } from '../calendar-items';
import ActionConfirmDialog from './action-confirm-dialog.vue';

vi.mock('@/composable/formatters', () => ({
  useFormatCurrency: () => ({
    formatAmountByCurrencyCode: ({ amount }: { amount: number }) => `$${amount}`,
  }),
}));

const { accounts } = vi.hoisted(() => ({ accounts: {} as Record<string, unknown> }));
vi.mock('@/stores', async () => {
  const { ref } = await import('vue');
  return { useAccountsStore: () => ({ accountsRecord: ref(accounts) }) };
});
vi.mock('pinia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pinia')>()),
  storeToRefs: (store: unknown) => store,
}));

const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: calendarEn } });

let wrapper: VueWrapper;
const mountDialog = async ({ confirmation }: { confirmation: unknown }) => {
  wrapper = mount(ActionConfirmDialog, {
    props: {
      open: true,
      confirmation: confirmation as CalendarConfirmation,
      'onUpdate:open': (open: boolean) => wrapper.setProps({ open }),
    },
    global: { plugins: [i18n] },
    attachTo: document.body,
  });
  await flushPromises();
};
const text = () => document.body.textContent ?? '';

const plan = ({ time, accountType }: { time: Date; accountType: ACCOUNT_TYPES }) => {
  accounts.a1 = { id: 'a1', type: accountType };
  const transaction = { id: 't1', accountId: 'a1', amount: 40, currencyCode: 'USD', time };
  return {
    action: 'mark-paid',
    item: { kind: 'planned', name: 'Gift', dayKey: toDayKey({ date: time }), overdueSince: null, transaction },
  };
};

describe('ActionConfirmDialog', () => {
  afterEach(() => wrapper.unmount());

  it('names the date and balance changes of a plan only when they happen', async () => {
    const lines = ['Its date changes to today.', 'The account balance updates.'];

    await mountDialog({
      confirmation: plan({ time: addDays(new Date(), 5), accountType: ACCOUNT_TYPES.system }),
    });
    for (const line of lines) expect(text()).toContain(line);

    await wrapper.setProps({
      confirmation: plan({
        time: subDays(new Date(), 5),
        accountType: ACCOUNT_TYPES.monobank,
      }) as unknown as CalendarConfirmation,
    });
    expect(text()).toContain('Gift ($40)');
    for (const line of lines) expect(text()).not.toContain(line);
  });

  it('names the missed due date of an overdue skip and confirms once on a double click', async () => {
    const item = { kind: 'recurring', name: 'Rent', dayKey: '2030-01-20', overdueSince: '2030-01-02' };
    const confirmation = { action: 'skip', item, isInstallment: false };
    await mountDialog({ confirmation });

    expect(text()).toContain('Rent, due 2 Jan 2030,');
    const button = [...document.body.querySelectorAll('button')].find((el) =>
      el.textContent?.includes('Skip payment'),
    )!;
    button.click();
    await flushPromises();
    button.click();
    await flushPromises();

    expect(wrapper.emitted('confirm')).toEqual([[confirmation]]);
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });
});
