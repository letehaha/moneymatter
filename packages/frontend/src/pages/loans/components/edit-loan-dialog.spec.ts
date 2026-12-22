import type { LoanApi, UpdateLoanPayload } from '@/api/loans';
import { createTestingPinia } from '@pinia/testing';
import * as dataMocks from '@tests/mocks';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, ref } from 'vue';
import { createI18n } from 'vue-i18n';

import EditLoanDialog from './edit-loan-dialog.vue';
import LoanForm from './loan-form.vue';

const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }));

vi.mock('@/composable/data-queries/loans', () => ({
  useUpdateLoan: () => ({ mutateAsync, isPending: ref(false) }),
}));

vi.mock('@/api/user-settings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getUserSettings: vi.fn().mockResolvedValue({}),
}));

const [userDefault, loanDefault, otherCategory] = dataMocks.USER_CATEGORIES as [
  (typeof dataMocks.USER_CATEGORIES)[number],
  (typeof dataMocks.USER_CATEGORIES)[number],
  (typeof dataMocks.USER_CATEGORIES)[number],
];

const AlertDialogStub = defineComponent({
  name: 'AlertDialogStub',
  props: { open: Boolean },
  emits: ['update:open', 'confirm', 'cancel'],
  template: '<div v-if="open"><slot name="description" /></div>',
});

const mountDialog = ({
  defaultCategoryId,
  sameCurrencyPaymentsCount = 0,
  defaultCategoryPaymentsCount = 3,
}: {
  defaultCategoryId: string | null;
  sameCurrencyPaymentsCount?: number;
  defaultCategoryPaymentsCount?: number;
}) => {
  const loan = {
    id: 'loan',
    loanDetails: { defaultCategoryId },
    sameCurrencyPaymentsCount,
    defaultCategoryPaymentsCount,
  } as unknown as LoanApi;

  const wrapper = mount(EditLoanDialog, {
    props: { open: true, loan },
    global: {
      stubs: {
        LoanForm: true,
        ResponsiveDialog: { template: '<div><slot /></div>' },
        ResponsiveAlertDialog: AlertDialogStub,
      },
      plugins: [
        createTestingPinia({
          createSpy: vi.fn,
          initialState: {
            user: { user: { ...dataMocks.USER, defaultCategoryId: userDefault.id } },
            categories: { categories: dataMocks.USER_CATEGORIES },
          },
        }),
        createI18n({
          legacy: false,
          locale: 'en',
          missingWarn: false,
          fallbackWarn: false,
          messages: {
            en: {
              forms: { loan: { recategorizePaymentsDescription: 'from {from} to {to}' } },
              common: { labels: { unknown: 'Unknown' } },
            },
          },
        }),
      ],
    },
  });

  const dialogs = wrapper.findAllComponents(AlertDialogStub);
  const applyDialog = dialogs[0]!;
  const recategorizeDialog = dialogs[1]!;
  const submit = async (payload: UpdateLoanPayload) => {
    wrapper.findComponent(LoanForm).vm.$emit('submit', payload);
    await flushPromises();
  };
  // The real dialog emits its answer first, then closes itself.
  const answer = async ({ dialog, event }: { dialog: typeof applyDialog; event: 'confirm' | 'cancel' }) => {
    dialog.vm.$emit(event);
    dialog.vm.$emit('update:open', false);
    await flushPromises();
  };

  return { wrapper, applyDialog, recategorizeDialog, submit, answer };
};

describe('EditLoanDialog confirmations', () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue({});
  });

  it('asks about existing payments, then about recategorizing, and sends both answers', async () => {
    const { applyDialog, recategorizeDialog, submit, answer } = mountDialog({
      defaultCategoryId: loanDefault.id,
      sameCurrencyPaymentsCount: 2,
    });

    await submit({ countPrincipalAsSpending: false, defaultCategoryId: otherCategory.id });
    expect(applyDialog.props('open')).toBe(true);
    expect(recategorizeDialog.props('open')).toBe(false);

    await answer({ dialog: applyDialog, event: 'confirm' });
    expect(applyDialog.props('open')).toBe(false);
    expect(recategorizeDialog.props('open')).toBe(true);
    expect(recategorizeDialog.text()).toBe(`from ${loanDefault.name} to ${otherCategory.name}`);
    expect(mutateAsync).not.toHaveBeenCalled();

    await answer({ dialog: recategorizeDialog, event: 'confirm' });
    expect(mutateAsync).toHaveBeenCalledExactlyOnceWith({
      id: 'loan',
      countPrincipalAsSpending: false,
      defaultCategoryId: otherCategory.id,
      applyToExistingPayments: true,
      recategorizePastPayments: true,
    });
  });

  it('sends recategorizePastPayments: false for "only new payments", and the user default as the target when cleared', async () => {
    const { recategorizeDialog, submit, answer } = mountDialog({ defaultCategoryId: loanDefault.id });

    await submit({ defaultCategoryId: null });
    expect(recategorizeDialog.text()).toBe(`from ${loanDefault.name} to ${userDefault.name}`);

    await answer({ dialog: recategorizeDialog, event: 'cancel' });
    expect(mutateAsync).toHaveBeenCalledExactlyOnceWith({
      id: 'loan',
      defaultCategoryId: null,
      recategorizePastPayments: false,
    });
  });

  it('saves without asking when the effective category stays or no payment uses it', async () => {
    const unchanged = mountDialog({ defaultCategoryId: null });
    await unchanged.submit({ defaultCategoryId: userDefault.id });
    expect(unchanged.recategorizeDialog.props('open')).toBe(false);
    expect(mutateAsync).toHaveBeenLastCalledWith({ id: 'loan', defaultCategoryId: userDefault.id });

    const noPayments = mountDialog({ defaultCategoryId: loanDefault.id, defaultCategoryPaymentsCount: 0 });
    await noPayments.submit({ defaultCategoryId: otherCategory.id });
    expect(noPayments.recategorizeDialog.props('open')).toBe(false);
    expect(mutateAsync).toHaveBeenLastCalledWith({ id: 'loan', defaultCategoryId: otherCategory.id });
    expect(mutateAsync).toHaveBeenCalledTimes(2);
  });

  it('drops the pending save when a confirm is dismissed without an answer', async () => {
    const { applyDialog, recategorizeDialog, submit, answer } = mountDialog({
      defaultCategoryId: loanDefault.id,
      sameCurrencyPaymentsCount: 2,
    });

    await submit({ defaultCategoryId: otherCategory.id });
    recategorizeDialog.vm.$emit('update:open', false);
    await flushPromises();
    expect(recategorizeDialog.props('open')).toBe(false);

    await submit({ countPrincipalAsSpending: false });
    applyDialog.vm.$emit('update:open', false);
    await flushPromises();
    expect(applyDialog.props('open')).toBe(false);

    // A stale answer after the dismissal saves nothing.
    await answer({ dialog: applyDialog, event: 'confirm' });
    expect(mutateAsync).not.toHaveBeenCalled();
  });
});
