import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Tags from '@models/tags.model';
import TransactionTags from '@models/transaction-tags.model';
import type Transactions from '@models/transactions.model';
import { DOMAIN_EVENTS, eventBus } from '@services/common/event-bus';

/** Replaces the row's tags; `null` or an empty list clears them. */
export const setTransactionTags = async ({
  transaction,
  tagIds,
  userId,
}: {
  transaction: Transactions;
  tagIds: string[] | null;
  /** The caller, who must own every tag that is new to the row. */
  userId: number;
}): Promise<void> => {
  if (!tagIds?.length) {
    await transaction.$set('tags', []);
    return;
  }

  // On a shared account the row may already carry another member's tags, and clients
  // resend the full list, so only ids new to the row must be the caller's.
  const currentLinks = await TransactionTags.findAll({
    where: { transactionId: transaction.id },
    attributes: ['tagId'],
  });
  const carriedTagIds = new Set<string>(currentLinks.map((link) => link.tagId));
  const newTagIds = [...new Set(tagIds)].filter((tagId) => !carriedTagIds.has(tagId));

  if (newTagIds.length && (await Tags.count({ where: { id: newTagIds, userId } })) !== newTagIds.length) {
    throw new ValidationError({ message: t({ key: 'transactions.invalidTagIds' }) });
  }

  await transaction.$set('tags', [...new Set(tagIds)]);

  // Drives the real-time reminders check.
  eventBus.emit(DOMAIN_EVENTS.TRANSACTIONS_TAGGED, { tagIds, userId });
};
