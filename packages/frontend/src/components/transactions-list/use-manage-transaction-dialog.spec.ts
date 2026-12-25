import { loadTransactionsByTransferId } from '@/api/transactions';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import {
  ACCOUNT_CATEGORIES,
  type AccountModel,
  TRANSACTION_TRANSFER_NATURE,
  type TransactionModel,
} from '@bt/shared/types';
import {
  buildSystemExpenseTransaction,
  buildSystemTransferExpenseTransaction,
  buildSystemTransferOppositeTransaction,
  getUahAccount,
} from '@tests/mocks';
import { flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useManageTransactionDialog } from './use-manage-transaction-dialog';

const { addErrorNotification } = vi.hoisted(() => ({ addErrorNotification: vi.fn() }));

vi.mock('@/api/transactions', () => ({ loadTransactionById: vi.fn(), loadTransactionsByTransferId: vi.fn() }));
vi.mock('@/components/notification-center', () => ({
  useNotificationCenter: () => ({ addErrorNotification }),
}));
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key } } }));
vi.mock('@/lib/sentry', () => ({ captureException: vi.fn() }));
vi.mock('@/stores', async () => {
  const { defineStore } = await import('pinia');
  const { ref: vueRef } = await import('vue');
  return { useAccountsStore: defineStore('accounts', () => ({ accountsRecord: vueRef({}) })) };
});

const cash = getUahAccount() as AccountModel;
const loan = { id: 'loan-account', accountCategory: ACCOUNT_CATEGORIES.loan } as AccountModel;

const setup = ({ accounts }: { accounts: AccountModel[] }) => {
  setActivePinia(createPinia());
  const store = useAccountsStore() as unknown as { accountsRecord: Record<string, AccountModel> };
  store.accountsRecord = Object.fromEntries(accounts.map((account) => [account.id, account]));

  const cashLeg = buildSystemTransferExpenseTransaction({
    accountId: cash.id,
    transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
  });
  const loanLeg = buildSystemTransferOppositeTransaction({
    accountId: loan.id,
    transferId: cashLeg.transferId,
    transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
  });
  return { dialog: useManageTransactionDialog(), cashLeg, loanLeg };
};

describe('useManageTransactionDialog two-leg rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['cash', true],
    ['loan', false],
  ])('opens the transaction dialog on the cash leg when the %s leg is clicked', (_, isCashClicked) => {
    const { dialog, cashLeg, loanLeg } = setup({ accounts: [cash, loan] });

    dialog.handleRecordClick(isCashClicked ? [cashLeg, loanLeg] : [loanLeg, cashLeg]);

    expect(dialog.isDialogVisible.value).toBe(true);
    expect(dialog.dialogProps.value).toEqual({ transaction: cashLeg, oppositeTransaction: loanLeg });
  });

  it('opens the transaction dialog when the loan is not among the caller accounts', () => {
    const { dialog, cashLeg, loanLeg } = setup({ accounts: [cash] });

    dialog.handleRecordClick([loanLeg, cashLeg]);

    expect(dialog.isDialogVisible.value).toBe(true);
    expect(dialog.dialogProps.value).toEqual({ transaction: cashLeg, oppositeTransaction: loanLeg });
  });

  it('loads the missing leg before opening a loan payment', async () => {
    const { dialog, cashLeg, loanLeg } = setup({ accounts: [cash, loan] });
    vi.mocked(loadTransactionsByTransferId).mockResolvedValue([loanLeg, cashLeg]);

    dialog.handleRecordClick([loanLeg, undefined]);
    await flushPromises();

    expect(loadTransactionsByTransferId).toHaveBeenCalledWith(loanLeg.transferId);
    expect(dialog.dialogProps.value).toEqual({ transaction: cashLeg, oppositeTransaction: loanLeg });
  });

  it('loads the missing leg before opening a transfer between accounts', async () => {
    const { dialog } = setup({ accounts: [cash] });
    const expense = buildSystemTransferExpenseTransaction({ accountId: cash.id });
    const income = buildSystemTransferOppositeTransaction({ transferId: expense.transferId });
    vi.mocked(loadTransactionsByTransferId).mockResolvedValue([expense, income]);

    dialog.handleRecordClick([expense, undefined]);
    await flushPromises();

    expect(loadTransactionsByTransferId).toHaveBeenCalledWith(expense.transferId);
    expect(dialog.dialogProps.value).toEqual({ transaction: expense, oppositeTransaction: income });
  });

  it('reports an error and keeps the dialog closed when the fetch fails', async () => {
    const { dialog, loanLeg } = setup({ accounts: [cash, loan] });
    vi.mocked(loadTransactionsByTransferId).mockRejectedValue(new Error('network'));

    dialog.handleRecordClick([loanLeg, undefined]);
    await flushPromises();

    expect(dialog.isDialogVisible.value).toBe(false);
    expect(addErrorNotification).toHaveBeenCalledWith('dialogs.manageTransaction.oppositeLegLoadError');
    expect(captureException).toHaveBeenCalledOnce();
  });

  it('opens the clicked leg alone when the partner leg is not returned', async () => {
    const { dialog, loanLeg } = setup({ accounts: [cash, loan] });
    vi.mocked(loadTransactionsByTransferId).mockResolvedValue([loanLeg]);

    dialog.handleRecordClick([loanLeg, undefined]);
    await flushPromises();

    expect(dialog.isDialogVisible.value).toBe(true);
    expect(addErrorNotification).not.toHaveBeenCalled();
  });

  it('drops a partner fetch that resolves after a later click', async () => {
    const { dialog, cashLeg, loanLeg } = setup({ accounts: [cash, loan] });
    let resolveLegs!: (legs: TransactionModel[]) => void;
    vi.mocked(loadTransactionsByTransferId).mockReturnValue(new Promise((resolve) => (resolveLegs = resolve)));
    const otherTx = buildSystemExpenseTransaction({ accountId: cash.id });

    dialog.handleRecordClick([loanLeg, undefined]);
    dialog.handleRecordClick([otherTx, undefined]);
    resolveLegs([loanLeg, cashLeg]);
    await flushPromises();

    expect(dialog.dialogProps.value).toEqual({ transaction: otherTx, oppositeTransaction: undefined });
  });
});
