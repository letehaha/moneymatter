import { deleteAttachment, loadTransactionAttachments } from '@/api/attachments';
import commonEn from '@/i18n/locales/chunks/en/common.json';
import dialogsEn from '@/i18n/locales/chunks/en/dialogs.json';
import type { AccountModel, TransactionAttachmentModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { getUah2Account, getUahAccount } from '@tests/mocks';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FunctionalComponent } from 'vue';
import { createI18n } from 'vue-i18n';

import TransactionAttachments from './transaction-attachments.vue';

const { slotOnly } = vi.hoisted(() => {
  const component: FunctionalComponent = (_, { slots }) => slots.default?.();
  return { slotOnly: component };
});

vi.mock('@/api/attachments', () => ({
  deleteAttachment: vi.fn(),
  loadTransactionAttachments: vi.fn(),
  uploadTransactionAttachment: vi.fn(),
}));
vi.mock('@/stores', () => ({ useUserStore: () => ({ isDemo: false, isFeatureGated: () => false }) }));
vi.mock('@/components/notification-center', () => ({
  NotificationType: { error: 'error' },
  useNotificationCenter: () => ({
    addNotification: vi.fn(),
    addSuccessNotification: vi.fn(),
    addErrorNotification: vi.fn(),
  }),
}));
vi.mock('@/components/billing/plan-restricted.vue', () => ({ default: slotOnly }));
vi.mock('@/components/demo/demo-restricted.vue', () => ({ default: slotOnly }));
vi.mock('@/components/common/responsive-dialog.vue', () => ({ default: slotOnly }));
vi.mock('@/components/common/responsive-tooltip.vue', () => ({ default: slotOnly }));
vi.mock('@/components/lib/ui/tooltip', () => ({ DesktopOnlyTooltip: slotOnly }));
vi.mock('@/components/common/dropzone', () => ({ MultiFileDropzone: () => null }));
vi.mock('@/components/common/account-logo.vue', () => ({ default: () => null }));
vi.mock('./attachment-viewer-dialog.vue', () => ({ default: () => null }));
vi.mock('@/components/common/responsive-alert-dialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      props: { open: { type: Boolean, default: false } },
      emits: ['update:open', 'confirm'],
      setup(props, { emit }) {
        return () => (props.open ? h('button', { 'data-testid': 'confirm', onClick: () => emit('confirm') }) : null);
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

const file = ({ id, filename }: { id: string; filename: string }) =>
  ({ id, filename, size: 10, mimeType: 'application/pdf' }) as TransactionAttachmentModel;

const mountPair = async ({
  from,
  to,
}: {
  from: TransactionAttachmentModel[];
  to: TransactionAttachmentModel[] | Error;
}) => {
  let stored: Record<string, TransactionAttachmentModel[] | Error> = { from, to };
  vi.mocked(loadTransactionAttachments).mockImplementation(async ({ transactionId }) => {
    const files = stored[transactionId]!;
    if (files instanceof Error) throw files;
    return files;
  });
  vi.mocked(deleteAttachment).mockImplementation(async ({ id }) => {
    stored = Object.fromEntries(
      Object.entries(stored).map(([key, files]) => [
        key,
        files instanceof Error ? files : files.filter((item) => item.id !== id),
      ]),
    );
  });

  const wrapper = mount(TransactionAttachments, {
    props: {
      accounts: { from: getUahAccount() as AccountModel, to: getUah2Account() as AccountModel },
      transactionIds: { from: 'from', to: 'to' },
      pending: [],
      pendingToSide: undefined,
    },
    global: {
      plugins: [
        i18n,
        [VueQueryPlugin, { queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }],
      ],
    },
  });
  const deleteButtons = () => wrapper.findAll(`button[aria-label="${t('common.actions.delete')}"]`);
  const toggle = () => wrapper.find('button[aria-pressed]');
  const deleteFile = async ({ index }: { index: number }) => {
    vi.mocked(deleteAttachment).mockClear();
    const count = deleteButtons().length;
    await deleteButtons()[index]!.trigger('click');
    await wrapper.find('[data-testid="confirm"]').trigger('click');
    await vi.waitFor(() => expect(deleteButtons().length).toBeLessThan(count));
    return vi.mocked(deleteAttachment).mock.calls.map(([params]) => params.id);
  };
  return { wrapper, deleteButtons, toggle, deleteFile };
};

describe('TransactionAttachments of a saved pair', () => {
  beforeEach(() => vi.clearAllMocks());

  it('deletes shared files from both sides, one after another', async () => {
    const { deleteButtons, toggle, deleteFile } = await mountPair({
      from: [file({ id: 'a-from', filename: 'a.pdf' }), file({ id: 'b-from', filename: 'b.pdf' })],
      to: [file({ id: 'a-to', filename: 'a.pdf' }), file({ id: 'b-to', filename: 'b.pdf' })],
    });
    await vi.waitFor(() => expect(toggle().attributes('disabled')).toBeUndefined());

    expect(deleteButtons()).toHaveLength(2);
    expect(await deleteFile({ index: 0 })).toEqual(['a-from', 'a-to']);
    expect(toggle().attributes('aria-pressed')).toBe('false');
    expect(await deleteFile({ index: 0 })).toEqual(['b-from', 'b-to']);
  });

  it('stays split, one file per delete, after the lists of both sides become the same', async () => {
    const { deleteButtons, toggle, deleteFile } = await mountPair({
      from: [file({ id: 'a-from', filename: 'a.pdf' }), file({ id: 'b-from', filename: 'b.pdf' })],
      to: [file({ id: 'a-to', filename: 'a.pdf' })],
    });
    await vi.waitFor(() => expect(deleteButtons()).toHaveLength(3));
    expect(toggle().attributes('aria-disabled')).toBe('true');

    expect(await deleteFile({ index: 1 })).toEqual(['b-from']);
    await vi.waitFor(() => expect(toggle().attributes('aria-disabled')).toBeUndefined());
    expect(toggle().attributes('aria-pressed')).toBe('true');

    expect(await deleteFile({ index: 0 })).toEqual(['a-from']);
  });

  it('shows the error and lets nothing change when one list fails to load', async () => {
    const { wrapper, deleteButtons, toggle } = await mountPair({
      from: [file({ id: 'a-from', filename: 'a.pdf' })],
      to: new Error('network'),
    });

    await vi.waitFor(() =>
      expect(wrapper.text()).toContain(t('dialogs.manageTransaction.form.attachments.listLoadFailed')),
    );
    expect(toggle().attributes('disabled')).toBeDefined();
    expect(deleteButtons()).toHaveLength(1);
    expect(deleteButtons()[0]!.attributes('disabled')).toBeDefined();
  });
});
