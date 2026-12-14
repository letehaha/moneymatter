import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import LoanDetails from '@models/loan-details.model';
import Tags from '@models/tags.model';
import TransactionTags from '@models/transaction-tags.model';
import type Transactions from '@models/transactions.model';
import { addTagsToTransactions } from '@services/tags/add-tags-to-transactions';

// Same cap as `tagIds` in the transactions controller schemas: a row above it fails every later edit.
const MAX_TRANSACTION_TAGS = 20;

/**
 * Adds the loan's payment tags to the cash leg of a pair that just became a payment on it.
 * Add-only, so the row keeps its own tags, and only as many as fit under the tag cap. Tags are
 * per user: a payment by another user (the legs have different owners) gets none.
 */
export const applyLoanPaymentTags = async ({
  baseTx,
  oppositeTx,
}: {
  baseTx: Transactions;
  oppositeTx: Transactions;
}): Promise<void> => {
  if (baseTx.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_to_loan) return;
  if (baseTx.userId !== oppositeTx.userId) return;

  const loan = await LoanDetails.findOne({
    where: { accountId: oppositeTx.accountId, userId: baseTx.userId },
    attributes: ['id'],
    include: [{ model: Tags, as: 'paymentTags', attributes: ['id'], through: { attributes: [] } }],
    order: [[{ model: Tags, as: 'paymentTags' }, 'name', 'ASC']],
  });
  if (!loan?.paymentTags?.length) return;

  const existing = await TransactionTags.findAll({ where: { transactionId: baseTx.id }, attributes: ['tagId'] });
  const existingIds = new Set(existing.map((row) => row.tagId));
  const tagIds = loan.paymentTags
    .map((tag) => tag.id)
    .filter((id) => !existingIds.has(id))
    .slice(0, Math.max(0, MAX_TRANSACTION_TAGS - existingIds.size));

  await addTagsToTransactions({ userId: baseTx.userId, tagIds, transactionIds: [baseTx.id] });
};
