import { loadTransactionsByTransferId } from '@/api/transactions';
import { useNotificationCenter } from '@/components/notification-center';
import { captureException } from '@/lib/sentry';
import type { TransactionModel } from '@bt/shared/types';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

/** State for `LoanPaymentDialog`: opens a payment from its loan leg, loading the cash leg when it isn't at hand. */
export const useOpenLoanPayment = () => {
  const { t } = useI18n();
  const { addErrorNotification } = useNotificationCenter();

  const isDialogOpen = ref(false);
  const dialogLegs = ref<{ cashLeg: TransactionModel; loanLeg: TransactionModel } | null>(null);

  const showDialog = ({ cashLeg, loanLeg }: { cashLeg: TransactionModel; loanLeg: TransactionModel }) => {
    dialogLegs.value = { cashLeg, loanLeg };
    isDialogOpen.value = true;
  };
  const notifyError = () => addErrorNotification(t('loans.detail.payments.loadError'));

  const openPayment = async ({
    loanLegId,
    transferId,
    loanLeg,
    cashLeg,
  }: {
    loanLegId: string;
    transferId: string | null;
    loanLeg?: TransactionModel;
    cashLeg?: TransactionModel;
  }) => {
    if (loanLeg && cashLeg) {
      showDialog({ cashLeg, loanLeg });
      return;
    }
    // An orphaned leg has no transferId: there is no cash leg to edit through the loan dialog.
    if (!transferId) {
      notifyError();
      return;
    }
    try {
      const legs = await loadTransactionsByTransferId(transferId);
      const foundLoanLeg = loanLeg ?? legs?.find((leg) => leg.id === loanLegId);
      const foundCashLeg = legs?.find((leg) => leg.id !== loanLegId);
      if (!foundLoanLeg || !foundCashLeg) {
        notifyError();
        return;
      }
      showDialog({ cashLeg: foundCashLeg, loanLeg: foundLoanLeg });
    } catch (error) {
      captureException({ error, context: { source: 'loanPayment', transferId } });
      notifyError();
    }
  };

  return { isDialogOpen, dialogLegs, openPayment };
};
