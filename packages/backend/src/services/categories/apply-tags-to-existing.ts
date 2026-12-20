import { type RecordId, TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import Categories from '@models/categories.model';
import { connection } from '@models/connection';
import Tags from '@models/tags.model';
import { DOMAIN_EVENTS, eventBus } from '@services/common/event-bus';
import { withTransaction } from '@services/common/with-transaction';
import { MAX_TRANSACTION_TAGS } from '@services/tags/add-tags-to-transactions';
import { syncLegsOfMains } from '@services/transactions/payment-legs';
import { QueryTypes } from 'sequelize';

/**
 * Adds a category's default tags to everything already filed under it: whole transactions get
 * them directly, split parts get them on the split so the other parts stay untouched.
 * Add-only. Transfers are skipped: they can store a category the user never picked or sees.
 * So is anything the tags would push over the tag cap.
 */
export const applyCategoryTagsToExisting = withTransaction(
  async ({
    userId,
    categoryId,
  }: {
    userId: number;
    categoryId: RecordId;
  }): Promise<{ updatedTransactionsCount: number }> => {
    const category = await findOrThrowNotFound({
      query: Categories.findOne({
        where: { id: categoryId, userId },
        attributes: ['id'],
        include: [{ model: Tags, as: 'defaultTags', attributes: ['id'], through: { attributes: [] } }],
      }),
      message: t({ key: 'categories.notFound' }),
    });
    const tagIds = (category.defaultTags ?? []).map((tag) => tag.id);
    if (tagIds.length === 0) return { updatedTransactionsCount: 0 };

    // Scoped by account owner, not row creator: on a shared account a recipient's row can use
    // the owner's category. `IS DISTINCT FROM` skips rows whose splits cover the whole amount,
    // where nothing is left under the row's own category.
    const taggedRows: { transactionId: string }[] = await connection.sequelize.query(
      `
      -- planned-ok: the user asked for every row under the category, and plans own tags too
      WITH eligible AS NOT MATERIALIZED (
        SELECT t."id", t."amount", t."categoryId"
          FROM "Transactions" t
          JOIN "Accounts" a ON a."id" = t."accountId"
         WHERE a."userId" = :userId
           AND t."deletedAt" IS NULL
           AND t."paymentParentId" IS NULL
           AND t."transferNature" = :notTransfer
      ),
      tagged_transactions AS (
        INSERT INTO "TransactionTags" ("tagId", "transactionId")
        SELECT ct."tagId", e."id"
          FROM eligible e
          JOIN "CategoryTags" ct ON ct."categoryId" = e."categoryId"
         WHERE e."categoryId" = :categoryId
           AND e."amount" IS DISTINCT FROM (
             SELECT SUM(s."amount") FROM "TransactionSplits" s WHERE s."transactionId" = e."id"
           )
           AND (
             SELECT COUNT(*) FROM "TransactionTags" tt
              WHERE tt."transactionId" = e."id" AND tt."tagId" NOT IN (:tagIds)
           ) <= :maxOtherTags
        ON CONFLICT DO NOTHING
        RETURNING "transactionId"
      ),
      tagged_splits AS (
        INSERT INTO "TransactionSplitTags" ("tagId", "splitId")
        SELECT ct."tagId", s."id"
          FROM "TransactionSplits" s
          JOIN eligible e ON e."id" = s."transactionId"
          JOIN "CategoryTags" ct ON ct."categoryId" = s."categoryId"
         WHERE s."categoryId" = :categoryId
           AND (
             SELECT COUNT(*) FROM "TransactionSplitTags" st
              WHERE st."splitId" = s."id" AND st."tagId" NOT IN (:tagIds)
           ) <= :maxOtherTags
        ON CONFLICT DO NOTHING
        RETURNING "splitId"
      )
      SELECT "transactionId" FROM tagged_transactions
      UNION
      SELECT s."transactionId" FROM tagged_splits ts JOIN "TransactionSplits" s ON s."id" = ts."splitId"
      `,
      {
        type: QueryTypes.SELECT,
        replacements: {
          userId,
          categoryId,
          tagIds,
          maxOtherTags: MAX_TRANSACTION_TAGS - tagIds.length,
          notTransfer: TRANSACTION_TRANSFER_NATURE.not_transfer,
        },
      },
    );

    if (taggedRows.length > 0) {
      await syncLegsOfMains({ mainIds: taggedRows.map((row) => row.transactionId) });
      eventBus.emit(DOMAIN_EVENTS.TRANSACTIONS_TAGGED, { tagIds, userId });
    }

    return { updatedTransactionsCount: taggedRows.length };
  },
);
