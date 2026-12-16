import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { ApiErrorResponseError } from '@/js/errors';
import { API_ERROR_CODES, type AccountModel } from '@bt/shared/types';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';

const {
  rebuildBalanceHistory,
  loadAccounts,
  invalidateQueries,
  addErrorNotification,
  addSuccessNotification,
  captureException,
} = vi.hoisted(() => ({
  rebuildBalanceHistory: vi.fn(),
  loadAccounts: vi.fn(),
  invalidateQueries: vi.fn(),
  addErrorNotification: vi.fn(),
  addSuccessNotification: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock('@/api/accounts', () => ({ rebuildBalanceHistory }));
vi.mock('@/stores', () => ({ useAccountsStore: () => ({ loadAccounts }) }));
vi.mock('@tanstack/vue-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }));
vi.mock('@/components/notification-center', () => ({
  useNotificationCenter: () => ({ addErrorNotification, addSuccessNotification }),
}));
vi.mock('@/lib/sentry', () => ({ captureException }));
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock('@/components/common/responsive-alert-dialog.vue', () => ({
  default: defineComponent({
    props: { open: Boolean },
    emits: ['confirm', 'update:open'],
    setup(props, { emit }) {
      return () => (props.open ? h('button', { 'data-test': 'confirm', onClick: () => emit('confirm') }) : null);
    },
  }),
}));

import AccountRebuildHistorySection from './account-rebuild-history-section.vue';

const account = { id: 'acc-1', name: 'Bank', canRebuildBalanceHistory: true } as unknown as AccountModel;

const confirmRebuild = async () => {
  const wrapper = mount(AccountRebuildHistorySection, { props: { account } });
  await wrapper.find('button').trigger('click');
  await wrapper.find('[data-test="confirm"]').trigger('click');
  await flushPromises();
  return wrapper;
};

describe('AccountRebuildHistorySection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rebuilds, then refreshes accounts and transaction-dependent queries', async () => {
    rebuildBalanceHistory.mockResolvedValue({});

    const wrapper = await confirmRebuild();

    expect(wrapper.find('[data-test="confirm"]').exists()).toBe(false);
    expect(rebuildBalanceHistory).toHaveBeenCalledWith({ id: 'acc-1' });
    expect(addSuccessNotification).toHaveBeenCalledWith('pages.account.rebuildBalanceHistory.success');
    expect(invalidateQueries).toHaveBeenCalledTimes(1);
    const { predicate } = invalidateQueries.mock.calls[0]![0] as {
      predicate: (query: { queryKey: string[] }) => boolean;
    };
    expect(predicate({ queryKey: [...VUE_QUERY_CACHE_KEYS.widgetBalanceTrend] })).toBe(true);
    expect(predicate({ queryKey: [...VUE_QUERY_CACHE_KEYS.accountSpecificTransactions, 'acc-1'] })).toBe(false);
    expect(loadAccounts).toHaveBeenCalledTimes(1);
  });

  it('shows the API message when the rebuild is refused, the generic one for an unexpected error, and none the API client handled', async () => {
    rebuildBalanceHistory.mockRejectedValueOnce(
      new ApiErrorResponseError('Sync running', { code: API_ERROR_CODES.validationError, message: 'Sync running' }),
    );
    await confirmRebuild();
    expect(addErrorNotification).toHaveBeenLastCalledWith('Sync running');
    expect(captureException).not.toHaveBeenCalled();

    const error = new TypeError('boom');
    rebuildBalanceHistory.mockRejectedValueOnce(error);
    await confirmRebuild();
    expect(addErrorNotification).toHaveBeenLastCalledWith('pages.account.rebuildBalanceHistory.error');
    expect(captureException).toHaveBeenCalledWith(expect.objectContaining({ error }));

    addErrorNotification.mockClear();
    rebuildBalanceHistory.mockRejectedValueOnce(
      new ApiErrorResponseError('Plan required', { code: API_ERROR_CODES.planRequired, message: 'Plan required' }),
    );
    await confirmRebuild();
    expect(addErrorNotification).not.toHaveBeenCalled();
    expect(loadAccounts).not.toHaveBeenCalled();
  });
});
