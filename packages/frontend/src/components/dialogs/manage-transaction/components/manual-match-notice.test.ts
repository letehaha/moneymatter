import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import commonEn from '@/i18n/locales/chunks/en/common.json';
import dialogsEn from '@/i18n/locales/chunks/en/dialogs.json';
import { ApiErrorResponseError } from '@/js/errors';
import { ACCOUNT_TYPES, type AccountModel, type TransactionModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';

import ManualMatchNotice from './manual-match-notice.vue';

const { mockUnmatch, mockAddSuccess, mockAddError, accountsRecord } = vi.hoisted(() => ({
  mockUnmatch: vi.fn(),
  mockAddSuccess: vi.fn(),
  mockAddError: vi.fn(),
  accountsRecord: {} as Record<string, unknown>,
}));

vi.mock('@/api/transactions', () => ({ unmatchTransaction: mockUnmatch }));
vi.mock('@/stores', () => ({ useAccountsStore: () => ({ accountsRecord }) }));

vi.mock('@/components/notification-center', () => ({
  NotificationType: { error: 'error' },
  useNotificationCenter: () => ({
    addNotification: vi.fn(),
    addSuccessNotification: mockAddSuccess,
    addErrorNotification: mockAddError,
  }),
}));

vi.mock('@/components/common/responsive-alert-dialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      props: { open: { type: Boolean, default: false }, confirmDisabled: Boolean },
      emits: ['update:open', 'confirm'],
      setup(props, { emit, slots }) {
        return () =>
          props.open
            ? h('div', { 'data-testid': 'confirm-dialog' }, [
                slots.title?.(),
                slots.description?.(),
                h('button', {
                  'data-testid': 'confirm',
                  disabled: props.confirmDisabled,
                  onClick: () => emit('confirm'),
                }),
              ])
            : null;
      },
    }),
  };
});

const i18n = createI18n({
  legacy: false,
  locale: 'en',
  missingWarn: false,
  messages: { en: { ...commonEn, ...dialogsEn } },
});
const t = (key: string) => (i18n.global as unknown as { t: (k: string) => string }).t(key);

const TRANSACTION = {
  id: 'tx-1',
  accountId: 'acc-1',
  manualMatch: { matchedAt: '2026-12-01T00:00:00.000Z' },
} as unknown as TransactionModel;
const OWNED = { id: 'acc-1', type: ACCOUNT_TYPES.monobank } as unknown as AccountModel;

const mountNotice = ({ account }: { account: AccountModel | undefined }) => {
  for (const key of Object.keys(accountsRecord)) delete accountsRecord[key];
  if (account) accountsRecord[TRANSACTION.accountId] = account;
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = mount(ManualMatchNotice, {
    props: { transaction: TRANSACTION },
    global: { plugins: [i18n, [VueQueryPlugin, { queryClient }]] },
  });
  return { wrapper, invalidate };
};

const unmatchButton = (wrapper: ReturnType<typeof mountNotice>['wrapper']) =>
  wrapper.findAll('button').find((button) => button.text() === t('dialogs.manageTransaction.manualMatch.unmatch'));

describe('ManualMatchNotice', () => {
  beforeEach(() => vi.clearAllMocks());

  it('unmatches after the confirm, refreshes transaction data, toasts and reports success', async () => {
    let resolve!: () => void;
    mockUnmatch.mockReturnValue(new Promise<void>((done) => (resolve = done)));
    const { wrapper, invalidate } = mountNotice({ account: OWNED });

    expect(wrapper.text()).toContain('Your bank reported this transaction, so it was merged with the one you added.');
    await unmatchButton(wrapper)!.trigger('click');
    expect(wrapper.find('[data-testid="confirm-dialog"]').text()).toContain('Unmatch this transaction?');

    await wrapper.find('[data-testid="confirm"]').trigger('click');
    await flushPromises();
    expect(mockUnmatch).toHaveBeenCalledWith({ id: 'tx-1' }, expect.anything());
    expect(unmatchButton(wrapper)!.attributes('disabled')).toBeDefined();
    expect(wrapper.emitted('update:pending')?.at(-1)).toEqual([true]);

    resolve();
    await flushPromises();
    expect(mockAddSuccess).toHaveBeenCalledWith('The two transactions are separate again.');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });
    expect(wrapper.emitted('unmatched')).toHaveLength(1);
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(false);
  });

  it("shows the server's message on failure and stays open", async () => {
    mockUnmatch.mockRejectedValue(
      new ApiErrorResponseError('conflict', {
        code: 'CONFLICT',
        message: 'Your bank is syncing this account.',
      } as never),
    );
    const { wrapper } = mountNotice({ account: OWNED });

    await unmatchButton(wrapper)!.trigger('click');
    await wrapper.find('[data-testid="confirm"]').trigger('click');
    await flushPromises();

    expect(mockAddError).toHaveBeenCalledWith('Your bank is syncing this account.');
    expect(wrapper.emitted('update:pending')?.at(-1)).toEqual([false]);
    expect(wrapper.emitted('unmatched')).toBeUndefined();
    expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(true);
  });

  it('keeps the line but hides Unmatch from a share recipient and on an account the caller cannot see', () => {
    const recipient = { ...OWNED, share: { isOwner: false } } as unknown as AccountModel;

    for (const account of [recipient, undefined]) {
      const { wrapper } = mountNotice({ account });
      expect(wrapper.text()).toContain('merged with the one you added');
      expect(unmatchButton(wrapper)).toBeUndefined();
    }
    expect(
      unmatchButton(mountNotice({ account: { ...OWNED, share: { isOwner: true } } as never }).wrapper),
    ).toBeDefined();
  });
});
