import type { RecordId } from '@bt/shared/types';
import TransferSuggestionDismissals from '@models/transfer-suggestion-dismissals.model';

/** Forgets a rejected pair, so the next scan can offer it again. Restoring a pair that is not rejected is harmless. */
export async function restoreTransferSuggestion({
  userId,
  expenseTransactionId,
  incomeTransactionId,
}: {
  userId: number;
  expenseTransactionId: RecordId;
  incomeTransactionId: RecordId;
}): Promise<void> {
  await TransferSuggestionDismissals.destroy({ where: { userId, expenseTransactionId, incomeTransactionId } });
}
