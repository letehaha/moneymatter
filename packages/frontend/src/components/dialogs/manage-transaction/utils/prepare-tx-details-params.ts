import type { editTransaction } from '@/api';
import type { TransactionModel } from '@bt/shared/types';

import type { UI_FORM_STRUCT } from '../types';
import { getChangedDetails } from './transfer-sides';

type EditParams = Parameters<typeof editTransaction>[0];

/**
 * Update payload for a row whose amount, date and account are managed elsewhere (a portfolio, a
 * venture deal, a vehicle, a valuation). It holds only changed details: the API refuses the rest.
 */
export const prepareTxDetailsParams = ({
  form,
  transaction,
}: {
  form: UI_FORM_STRUCT;
  transaction: TransactionModel;
}): EditParams => {
  const { note, ...changed } = getChangedDetails({ values: form, transaction });
  return { ...changed, ...(note !== undefined && { note: note ?? '' }), txId: transaction.id };
};
