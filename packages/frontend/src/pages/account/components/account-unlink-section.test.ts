import { RadioGroup } from '@/components/lib/ui/radio-group';
import { ApiErrorResponseError } from '@/js/errors';
import { API_ERROR_CODES, type AccountModel, TRANSACTION_TYPES, type UnlinkPreview } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, watch } from 'vue';

const {
  unlinkAccountFromBankConnection,
  getUnlinkPreview,
  addErrorNotification,
  addSuccessNotification,
  captureException,
} = vi.hoisted(() => ({
  unlinkAccountFromBankConnection: vi.fn(),
  getUnlinkPreview: vi.fn(),
  addErrorNotification: vi.fn(),
  addSuccessNotification: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock('@/stores', () => ({ useAccountsStore: () => ({ unlinkAccountFromBankConnection }) }));
vi.mock('@/api/accounts', () => ({ getUnlinkPreview }));
vi.mock('@/components/notification-center', () => ({
  useNotificationCenter: () => ({ addErrorNotification, addSuccessNotification }),
}));
vi.mock('@/composable/formatters', () => ({
  useFormatCurrency: () => ({ formatAccountAmount: ({ amount }: { amount: number }) => `${amount} USD` }),
}));
vi.mock('@/composable/use-date-locale', () => ({ useDateLocale: () => ({ format: () => '1 Dec 2026' }) }));
vi.mock('@/lib/sentry', () => ({ captureException }));
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
  }),
}));
vi.mock('@/components/common/alert-dialog.vue', () => ({
  default: defineComponent({
    props: { open: { type: Boolean, default: undefined }, acceptDisabled: Boolean },
    emits: ['accept', 'update:open'],
    setup(props, { emit, slots }) {
      const isOpen = ref(!!props.open);
      watch(
        () => props.open,
        (value) => {
          if (value !== undefined) isOpen.value = value;
        },
      );
      const setOpen = (value: boolean) => {
        isOpen.value = value;
        emit('update:open', value);
      };
      return () =>
        h('div', [
          h('div', { onClick: () => setOpen(true) }, slots.trigger?.()),
          ...(isOpen.value
            ? [
                slots.content?.(),
                h('button', { 'data-test': 'accept', disabled: props.acceptDisabled, onClick: () => emit('accept') }),
                h('button', { 'data-test': 'close', onClick: () => setOpen(false) }),
              ]
            : []),
        ]);
    },
  }),
}));
vi.mock('@/components/common/responsive-dialog.vue', () => ({
  default: defineComponent({
    setup(_, { slots }) {
      const isOpen = ref(false);
      return () =>
        h('div', [
          h('div', { onClick: () => (isOpen.value = true) }, slots.trigger?.()),
          ...(isOpen.value ? [slots.title?.(), slots.default?.()] : []),
        ]);
    },
  }),
}));

import AccountUnlinkSection from './account-unlink-section.vue';

const account = {
  id: 'acc-1',
  name: 'Seam Bank',
  bankDataProviderConnectionId: 'conn-1',
  bankSeamAt: '2026-12-01T00:00:00.000Z',
} as unknown as AccountModel;

const manualRow = (index: number): UnlinkPreview['manualTransactions'][number] => ({
  id: `tx-${index}` as UnlinkPreview['manualTransactions'][number]['id'],
  time: '2026-12-10T12:00:00.000Z',
  note: `Row ${index}`,
  amount: 10,
  transactionType: TRANSACTION_TYPES.expense,
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

const mountSection = ({ accountOverrides = {} }: { accountOverrides?: Partial<AccountModel> } = {}) =>
  mount(AccountUnlinkSection, {
    props: { account: { ...account, ...accountOverrides } as AccountModel },
    global: {
      stubs: { ClickToCopy: true, HintIcon: true },
      mocks: { $t: (key: string) => key },
      plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]],
    },
  });

const openDialog = async ({ accountOverrides = {} }: { accountOverrides?: Partial<AccountModel> } = {}) => {
  const wrapper = mountSection({ accountOverrides });
  await wrapper.find('button').trigger('click');
  await flushPromises();
  await wrapper.find('input').setValue(account.name);
  return wrapper;
};

const accept = async (wrapper: Awaited<ReturnType<typeof openDialog>>) => {
  await wrapper.find('[data-test="accept"]').trigger('click');
  await flushPromises();
};

describe('AccountUnlinkSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUnlinkPreview.mockResolvedValue({
      difference: 0,
      manualTransactionsCount: 0,
      manualTransactions: [],
      defaultResidualTarget: 'adjustment',
    });
    unlinkAccountFromBankConnection.mockResolvedValue(undefined);
  });

  it('asks nothing and sends no target when there is no difference', async () => {
    const wrapper = await openDialog();

    expect(getUnlinkPreview).toHaveBeenCalledWith({ id: account.id });
    expect(wrapper.findComponent(RadioGroup).exists()).toBe(false);

    await accept(wrapper);
    expect(unlinkAccountFromBankConnection).toHaveBeenCalledWith({ id: account.id, residualTarget: undefined });
  });

  it('shows the difference and the manual rows, preselects the default from the preview and sends either choice', async () => {
    getUnlinkPreview.mockResolvedValue({
      difference: 70,
      manualTransactionsCount: 7,
      manualTransactions: [1, 2, 3, 4, 5, 6, 7].map(manualRow),
      defaultResidualTarget: 'adjustment',
    });
    // A pending link absorb has no seam yet, but the unlink will stamp one first.
    const wrapper = await openDialog({ accountOverrides: { bankSeamAt: null } });

    expect(wrapper.text()).toContain('pages.account.unlink.residual.differenceLine {"amount":"70 USD"}');
    expect(wrapper.text()).toContain('pages.account.unlink.residual.manualRowsSummary {"count":7}');
    expect(wrapper.findAll('li')).toHaveLength(0);

    const viewRows = wrapper
      .findAll('button')
      .find((button) => button.text().includes('pages.account.unlink.residual.viewManualRows'))!;
    await viewRows.trigger('click');
    expect(wrapper.text()).toContain('pages.account.unlink.residual.manualRowsTitle');
    expect(wrapper.findAll('li').map((row) => row.text())).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((index) => expect.stringContaining(`Row ${index}`)),
    );
    expect(wrapper.text()).toContain('-10 USD');
    expect(wrapper.text()).not.toContain('pages.account.unlink.residual.andMore');
    expect(wrapper.findComponent(RadioGroup).props('modelValue')).toBe('adjustment');

    await accept(wrapper);
    expect(unlinkAccountFromBankConnection).toHaveBeenLastCalledWith({ id: account.id, residualTarget: 'adjustment' });

    await wrapper.find('#unlink-residual-opening-balance').trigger('click');
    expect(wrapper.findComponent(RadioGroup).props('modelValue')).toBe('opening-balance');
    // A successful unlink clears the typed name.
    await wrapper.find('input').setValue(account.name);
    await accept(wrapper);
    expect(unlinkAccountFromBankConnection).toHaveBeenLastCalledWith({
      id: account.id,
      residualTarget: 'opening-balance',
    });
  });

  it('counts every manual row in the summary and says how many the dialog leaves out', async () => {
    getUnlinkPreview.mockResolvedValue({
      difference: 70,
      manualTransactionsCount: 250,
      manualTransactions: Array.from({ length: 200 }, (_, index) => manualRow(index)),
      defaultResidualTarget: 'adjustment',
    });
    const wrapper = await openDialog();

    expect(wrapper.text()).toContain('pages.account.unlink.residual.manualRowsSummary {"count":250}');

    const viewRows = wrapper
      .findAll('button')
      .find((button) => button.text().includes('pages.account.unlink.residual.viewManualRows'))!;
    await viewRows.trigger('click');
    expect(wrapper.findAll('li')).toHaveLength(200);
    expect(wrapper.text()).toContain('pages.account.unlink.residual.andMore {"count":50}');
  });

  it('preselects the default the preview names, whatever bankSeamAt says, and lists no rows when there are none', async () => {
    getUnlinkPreview.mockResolvedValue({
      difference: -25,
      manualTransactionsCount: 0,
      manualTransactions: [],
      defaultResidualTarget: 'opening-balance',
    });
    const wrapper = await openDialog();

    expect(wrapper.text()).toContain('{"amount":"-25 USD"}');
    expect(wrapper.text()).not.toContain('pages.account.unlink.residual.manualRowsSummary');
    expect(wrapper.text()).not.toContain('pages.account.unlink.residual.viewManualRows');
    expect(wrapper.findAll('li')).toHaveLength(0);
    expect(wrapper.findComponent(RadioGroup).props('modelValue')).toBe('opening-balance');

    await accept(wrapper);
    expect(unlinkAccountFromBankConnection).toHaveBeenCalledWith({ id: account.id, residualTarget: 'opening-balance' });
  });

  it('keeps the confirm button disabled while the preview failed, until a retry loads it', async () => {
    getUnlinkPreview.mockRejectedValueOnce(new TypeError('network down'));
    const wrapper = await openDialog();

    expect(wrapper.text()).toContain('pages.account.unlink.residual.loadFailed');
    expect(wrapper.find('[data-test="accept"]').attributes('disabled')).toBeDefined();
    expect(captureException).toHaveBeenCalled();
    await accept(wrapper);
    expect(unlinkAccountFromBankConnection).not.toHaveBeenCalled();

    const retry = wrapper.findAll('button').find((button) => button.text().includes('common.actions.retry'))!;
    await retry.trigger('click');
    await flushPromises();

    expect(wrapper.text()).not.toContain('pages.account.unlink.residual.loadFailed');
    expect(wrapper.find('[data-test="accept"]').attributes('disabled')).toBeUndefined();
  });

  it("keeps the user's choice when the answer from an earlier open arrives late", async () => {
    const preview: UnlinkPreview = {
      difference: 70,
      manualTransactionsCount: 0,
      manualTransactions: [],
      defaultResidualTarget: 'adjustment',
    };
    const first = deferred<UnlinkPreview>();
    const second = deferred<UnlinkPreview>();
    getUnlinkPreview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const wrapper = mountSection();

    await wrapper.find('button').trigger('click');
    await flushPromises();
    await wrapper.find('[data-test="close"]').trigger('click');
    await wrapper.find('button').trigger('click');
    await flushPromises();
    await wrapper.find('input').setValue(account.name);

    expect(getUnlinkPreview).toHaveBeenCalledTimes(2);
    expect(wrapper.find('[data-test="accept"]').attributes('disabled')).toBeDefined();

    second.resolve(preview);
    await flushPromises();
    expect(wrapper.find('[data-test="accept"]').attributes('disabled')).toBeUndefined();
    await wrapper.find('#unlink-residual-opening-balance').trigger('click');

    first.resolve(preview);
    await flushPromises();
    expect(wrapper.findComponent(RadioGroup).props('modelValue')).toBe('opening-balance');

    await accept(wrapper);
    expect(unlinkAccountFromBankConnection).toHaveBeenCalledWith({ id: account.id, residualTarget: 'opening-balance' });
  });

  it("shows the server's message when the preview is refused", async () => {
    getUnlinkPreview.mockRejectedValue(
      new ApiErrorResponseError('Sync running', { code: API_ERROR_CODES.locked, message: 'Sync running' }),
    );
    const wrapper = await openDialog();

    expect(wrapper.text()).toContain('Sync running');
    expect(wrapper.text()).not.toContain('pages.account.unlink.residual.loadFailed');
    expect(wrapper.find('[data-test="accept"]').attributes('disabled')).toBeDefined();
    expect(captureException).not.toHaveBeenCalled();
  });

  it('shows the API message when the unlink is refused', async () => {
    unlinkAccountFromBankConnection.mockRejectedValue(
      new ApiErrorResponseError('Import still running', {
        code: API_ERROR_CODES.locked,
        message: 'Import still running',
      }),
    );

    await accept(await openDialog());

    expect(addErrorNotification).toHaveBeenCalledWith('Import still running');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('falls back to the generic message and reports an unexpected error', async () => {
    const error = new TypeError('boom');
    unlinkAccountFromBankConnection.mockRejectedValue(error);

    await accept(await openDialog());

    expect(addErrorNotification).toHaveBeenCalledWith('pages.account.unlink.error');
    expect(captureException).toHaveBeenCalledWith(expect.objectContaining({ error }));
  });
});
