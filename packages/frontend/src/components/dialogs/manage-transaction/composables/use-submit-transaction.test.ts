import { createTransaction, editTransaction } from '@/api';
import { uploadTransactionAttachment } from '@/api/attachments';
import { VERBOSE_PAYMENT_TYPES } from '@/common/const';
import { TRANSACTION_TRANSFER_NATURE, type TransactionModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import {
  buildSystemExpenseTransaction,
  buildSystemTransferExpenseTransaction,
  buildSystemTransferOppositeTransaction,
} from '@tests/mocks';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent } from 'vue';

import { FORM_TYPES, type UI_FORM_STRUCT } from '../types';
import { useSubmitTransaction } from './use-submit-transaction';

const { addErrorNotification, unlinkLoanPayment } = vi.hoisted(() => ({
  addErrorNotification: vi.fn(),
  unlinkLoanPayment: vi.fn(),
}));

vi.mock('@/api', () => ({ createTransaction: vi.fn(), editTransaction: vi.fn(), linkTransactions: vi.fn() }));
vi.mock('@/api/attachments', () => ({ uploadTransactionAttachment: vi.fn() }));
vi.mock('@/api/portfolios', () => ({ accountToPortfolioTransfer: vi.fn(), linkTransactionToPortfolio: vi.fn() }));
vi.mock('@/components/notification-center', () => ({ useNotificationCenter: () => ({ addErrorNotification }) }));
vi.mock('@/composable/data-queries/loans', () => ({
  useUnlinkLoanPayment: () => ({ mutateAsync: unlinkLoanPayment }),
}));
vi.mock('@/composable/data-queries/portfolio-transfers', () => ({ invalidateTransferRelatedQueries: vi.fn() }));
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key } } }));
vi.mock('@/lib/posthog', () => ({ trackAnalyticsEvent: vi.fn() }));
vi.mock('@/lib/sentry', () => ({ captureException: vi.fn() }));
vi.mock('@/stores/onboarding', () => ({ useOnboardingStore: () => ({ completeTask: vi.fn() }) }));
vi.mock('../utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils')>()),
  prepareTxUpdationParams: vi.fn(() => ({ txId: 'cash-leg' })),
}));

const cashLeg = buildSystemTransferExpenseTransaction({
  transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
});
const loanLeg = buildSystemTransferOppositeTransaction({
  accountId: 'loan-account' as TransactionModel['accountId'],
  transferId: cashLeg.transferId,
  transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
});

const mountSubmit = () => {
  const onSuccess = vi.fn();
  let mutation!: ReturnType<typeof useSubmitTransaction>;
  mount(
    defineComponent({
      setup() {
        mutation = useSubmitTransaction({ onSuccess });
        return () => null;
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient: new QueryClient() }]] } },
  );
  const submitLinkRemoval = () =>
    mutation
      .mutateAsync({
        form: { type: FORM_TYPES.expense, loan: { kind: 'removed' } } as UI_FORM_STRUCT,
        isFormCreation: false,
        isTransferTx: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
        isRecordBankLocked: false,
        transaction: cashLeg as TransactionModel,
        oppositeTransaction: loanLeg as TransactionModel,
      })
      .catch(() => undefined);
  return { mutation, onSuccess, submitLinkRemoval };
};

describe('useSubmitTransaction loan link removal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('unlinks the loan payment before editing the row', async () => {
    const calls: string[] = [];
    unlinkLoanPayment.mockImplementation(async () => calls.push('unlink'));
    vi.mocked(editTransaction).mockImplementation(async () => {
      calls.push('edit');
    });
    const { onSuccess, submitLinkRemoval } = mountSubmit();

    await submitLinkRemoval();
    await flushPromises();

    expect(calls).toEqual(['unlink', 'edit']);
    expect(unlinkLoanPayment).toHaveBeenCalledWith({ id: loanLeg.accountId, transactionId: cashLeg.id });
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it('skips the edit when the unlink fails', async () => {
    unlinkLoanPayment.mockRejectedValue(new Error('unlink failed'));
    const { onSuccess, submitLinkRemoval } = mountSubmit();

    await submitLinkRemoval();
    await flushPromises();

    expect(editTransaction).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(addErrorNotification).toHaveBeenCalledOnce();
  });

  it('reports a failed edit after the unlink and closes the stale form', async () => {
    unlinkLoanPayment.mockResolvedValue(undefined);
    vi.mocked(editTransaction).mockRejectedValue(new Error('edit failed'));
    const { onSuccess, submitLinkRemoval } = mountSubmit();

    await submitLinkRemoval();
    await flushPromises();

    expect(addErrorNotification).toHaveBeenCalledOnce();
    expect(addErrorNotification).toHaveBeenCalledWith('dialogs.manageTransaction.loanPayment.unlinkedEditFailed');
    expect(onSuccess).toHaveBeenCalledOnce();
  });
});

describe('useSubmitTransaction details-only rows', () => {
  it('sends only the edited detail', async () => {
    vi.clearAllMocks();
    vi.mocked(editTransaction).mockResolvedValue(undefined);
    const transaction = buildSystemExpenseTransaction({ note: 'old' });
    const { mutation } = mountSubmit();

    await mutation.mutateAsync({
      form: {
        type: FORM_TYPES.expense,
        amount: 999,
        time: new Date(0),
        account: null,
        note: 'new',
        paymentType: VERBOSE_PAYMENT_TYPES.find((item) => item.value === transaction.paymentType),
      } as UI_FORM_STRUCT,
      isFormCreation: false,
      isTransferTx: false,
      isCurrenciesDifferent: false,
      isOriginalRefundsOverriden: false,
      isRecordBankLocked: false,
      isDetailsOnly: true,
      transaction,
    });

    expect(editTransaction).toHaveBeenCalledOnce();
    expect(editTransaction).toHaveBeenCalledWith({ txId: transaction.id, note: 'new' });
  });
});

describe('useSubmitTransaction attachments of a new transfer', () => {
  const shared = new File(['a'], 'a.pdf');
  const own = new File(['b'], 'b.pdf');

  it.each([
    ['the same files to both sides', undefined, [shared]],
    ['each side its own files', [own], [own]],
    ['nothing to a side left empty', [], []],
  ])('uploads %s', async (_, pendingToSideAttachments, expectedToFiles) => {
    vi.clearAllMocks();
    vi.mocked(createTransaction).mockResolvedValue([cashLeg, loanLeg]);
    const { mutation } = mountSubmit();

    await mutation.mutateAsync({
      form: {
        type: FORM_TYPES.transfer,
        amount: 1,
        time: new Date(),
        account: { id: 'from' },
        toAccount: { id: 'to' },
        paymentType: VERBOSE_PAYMENT_TYPES[0],
      } as UI_FORM_STRUCT,
      isFormCreation: true,
      isTransferTx: true,
      isCurrenciesDifferent: false,
      isOriginalRefundsOverriden: false,
      isRecordBankLocked: false,
      pendingAttachments: [shared],
      pendingToSideAttachments,
    });

    const uploads = vi.mocked(uploadTransactionAttachment).mock.calls.map(([params]) => params);
    expect(uploads).toEqual([
      { transactionId: cashLeg.id, file: shared },
      ...expectedToFiles.map((file) => ({ transactionId: loanLeg.id, file })),
    ]);
  });
});
