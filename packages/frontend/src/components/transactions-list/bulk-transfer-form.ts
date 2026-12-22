import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import type { TransferDestinationType } from '@/components/dialogs/manage-transaction/composables/transfer-form';
import type { AccountModel, BulkTransferTarget, PortfolioModel, RecordId } from '@bt/shared/types';

export interface BulkTransferForm {
  type: TransferDestinationType;
  account: AccountModel | null;
  portfolio: PortfolioModel | null;
  cashAlreadyReflected: boolean;
}

export const getEmptyBulkTransferForm = (): BulkTransferForm => ({
  type: 'account',
  account: null,
  portfolio: null,
  cashAlreadyReflected: false,
});

/** `null` while nothing is picked for the active tab, which leaves the selected rows as they are. */
export const toBulkTransferTarget = ({ form }: { form: BulkTransferForm | null }): BulkTransferTarget | null => {
  if (!form) return null;

  if (form.type === 'portfolio') {
    return form.portfolio
      ? { kind: 'portfolio', portfolioId: form.portfolio.id as RecordId, affectsCash: !form.cashAlreadyReflected }
      : null;
  }

  if (!form.account) return null;
  if (form.account.id === OUT_OF_WALLET_ACCOUNT_MOCK.id) return { kind: 'out_of_wallet' };
  return { kind: 'account', accountId: form.account.id };
};
