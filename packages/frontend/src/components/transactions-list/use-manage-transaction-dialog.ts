import { loadTransactionById, loadTransactionsByTransferId } from '@/api/transactions';
import { isBankLockedLeg } from '@/common/utils/bank-row-permissions';
import { useNotificationCenter } from '@/components/notification-center';
import { i18n } from '@/i18n';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import { isTwoLegTransfer, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES, TransactionModel } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';

interface DialogProps {
  transaction: TransactionModel | undefined;
  oppositeTransaction: TransactionModel | undefined;
}

/**
 * Manages the transaction detail dialog state:
 * - Open/close state
 * - Transaction + opposite transaction props (for transfers)
 * - Transfer normalization (determines which side is primary vs opposite)
 * - Compact dialog detection (for portfolio transfers)
 */
export function useManageTransactionDialog() {
  const { accountsRecord } = storeToRefs(useAccountsStore());
  const { addErrorNotification } = useNotificationCenter();

  const isDialogVisible = ref(false);
  const dialogProps = ref<DialogProps>({
    transaction: undefined,
    oppositeTransaction: undefined,
  });

  const isCompactDialog = computed(() =>
    [TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio, TRANSACTION_TRANSFER_NATURE.transfer_to_venture].includes(
      dialogProps.value.transaction?.transferNature as TRANSACTION_TRANSFER_NATURE,
    ),
  );

  // A leg whose amount and date the bank owns. The dialog opens on such a leg so the form locks it;
  // a pre-seam manual leg is not one, so its transfer opens on the expense leg like a manual pair.
  const isLegBankLocked = ({ tx }: { tx: TransactionModel | undefined }): boolean =>
    isBankLockedLeg({ transaction: tx, account: tx ? accountsRecord.value[tx.accountId] : undefined });

  let isOpeningPaymentMain = false;
  // A multi-account payment is only editable through its main row.
  const openPaymentMain = async ({ mainId }: { mainId: string }) => {
    if (isOpeningPaymentMain) return;
    isOpeningPaymentMain = true;
    const notifyLoadError = () => addErrorNotification(i18n.global.t('common.transactions.record.payment.loadError'));
    try {
      const main = await loadTransactionById({ id: mainId });
      if (main) handleRecordClick([main, undefined]);
      else notifyLoadError();
    } catch (error) {
      notifyLoadError();
      captureException({ error, context: { source: 'openPaymentMain', transactionId: mainId } });
    } finally {
      isOpeningPaymentMain = false;
    }
  };

  const openDialog = ({
    baseTx,
    oppositeTx,
  }: {
    baseTx: TransactionModel;
    oppositeTx: TransactionModel | undefined;
  }) => {
    const isBaseExternal = isLegBankLocked({ tx: baseTx });
    const isOppositeExternal = isLegBankLocked({ tx: oppositeTx });
    const isExternalTransfer = isBaseExternal || isOppositeExternal;

    const modalOptions: DialogProps = {
      transaction: baseTx,
      oppositeTransaction: undefined,
    };

    if (isExternalTransfer) {
      modalOptions.transaction = isBaseExternal ? baseTx : oppositeTx;
      modalOptions.oppositeTransaction = isBaseExternal ? oppositeTx : baseTx;
    } else if (isTwoLegTransfer(baseTx.transferNature)) {
      const isValid = baseTx.transactionType === TRANSACTION_TYPES.expense;

      // Swap only when the opposite half is available. Otherwise the dialog
      // would open with transaction=undefined while still carrying an
      // oppositeTransaction, putting the form in "creation mode" with stale
      // linking state that the unlink path can't handle.
      if (isValid || oppositeTx) {
        modalOptions.transaction = isValid ? baseTx : oppositeTx;
        modalOptions.oppositeTransaction = isValid ? oppositeTx : baseTx;
      }
    }

    isDialogVisible.value = true;
    dialogProps.value = modalOptions;
  };

  // Bumped on every click, so a slow partner fetch never replaces a dialog opened by a later click.
  let latestClickId = 0;

  // The form fills a loan payment from both legs, so a row clicked before its partner loaded fetches it first.
  const openWithLoanLeg = async ({ tx }: { tx: TransactionModel }) => {
    const clickId = latestClickId;
    let oppositeTx: TransactionModel | undefined;
    try {
      const legs = await loadTransactionsByTransferId(tx.transferId!);
      // A leg the caller can't read is left out; the form then shows its loan-unavailable notice.
      oppositeTx = legs.find((leg) => leg.id !== tx.id);
    } catch (error) {
      if (clickId !== latestClickId) return;
      addErrorNotification(i18n.global.t('dialogs.manageTransaction.loanPayment.loadLegError'));
      captureException({ error, context: { source: 'openWithLoanLeg', transactionId: tx.id } });
      return;
    }
    if (clickId === latestClickId) openDialog({ baseTx: tx, oppositeTx });
  };

  const handleRecordClick = ([baseTx, oppositeTx]: [
    baseTx: TransactionModel,
    oppositeTx: TransactionModel | undefined,
  ]) => {
    latestClickId += 1;
    if (baseTx.paymentParentId) {
      void openPaymentMain({ mainId: baseTx.paymentParentId });
      return;
    }
    if (baseTx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan && !oppositeTx && baseTx.transferId) {
      void openWithLoanLeg({ tx: baseTx });
      return;
    }
    openDialog({ baseTx, oppositeTx });
  };

  const closeDialog = () => {
    isDialogVisible.value = false;
  };

  return {
    isDialogVisible,
    dialogProps,
    isCompactDialog,
    handleRecordClick,
    closeDialog,
  };
}
