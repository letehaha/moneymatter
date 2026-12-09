import { editTransaction } from '@/api';
import { TRANSACTION_TRANSFER_NATURE, type TransactionModel } from '@bt/shared/types';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { buildSystemTransferExpenseTransaction, buildSystemTransferOppositeTransaction } from '@tests/mocks';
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
        form: { type: FORM_TYPES.expense, loanAccount: null, isLoanLinkRemoved: true } as UI_FORM_STRUCT,
        isFormCreation: false,
        isTransferTx: false,
        isCurrenciesDifferent: false,
        isOriginalRefundsOverriden: false,
        isRecordBankLocked: false,
        isRecordOnBankAccount: false,
        transaction: cashLeg as TransactionModel,
        oppositeTransaction: loanLeg as TransactionModel,
      })
      .catch(() => undefined);
  return { onSuccess, submitLinkRemoval };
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
