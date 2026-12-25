import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  NONEXISTENT_ID,
  REVIEW_ITEM_TYPE,
  REVIEW_SETTINGS_DEFAULTS,
  TRANSACTION_TRANSFER_NATURE,
} from '@bt/shared/types';
import Tags from '@models/tags.model';
import { getUserDefaultCategory } from '@models/users.model';
import { getUserSettings } from '@services/user-settings/get-user-settings';

/** Older rows are history. A payee is asked about while it has a newer one from after the bank was connected. */
export const MAX_TRANSACTION_AGE_DAYS = 30;

const REVIEWED_TRANSFER_SQL = `(:transfers AND t."transferNature" = '${TRANSACTION_TRANSFER_NATURE.common_transfer}' AND t."transactionType" = 'expense')`;

/**
 * A file import stamps its rows and a bank sync owns the account type; only MCP queues any other row.
 * A row keeps its source after the bank confirms it (`manualMatch.original` holds its own data) or
 * after its bank account is unlinked (`originalSource`). After both it counts as a bank row.
 */
const CHECKED_SOURCE_SQL = `(CASE
  WHEN t."externalData"->'importDetails' IS NOT NULL
    OR t."externalData"#>'{manualMatch,original,externalData,importDetails}' IS NOT NULL THEN :checkImports
  WHEN t."externalData"->'originalSource' IS NOT NULL
    OR (t."accountType" <> '${ACCOUNT_TYPES.system}' AND t."externalData"->'manualMatch' IS NULL) THEN :checkBankSync
  ELSE :checkMcp
END)`;

const getReviewConfig = async ({ userId }: { userId: number }) => {
  const { review = {} } = await getUserSettings({ userId });

  // Settings keep the ids of deleted tags. Without this check a set of deleted tags would flag every expense.
  const requiredTags = review.requiredTagIds?.length
    ? await Tags.findAll({ where: { id: review.requiredTagIds, userId }, attributes: ['id'] })
    : [];

  return {
    ...REVIEW_SETTINGS_DEFAULTS,
    ...review,
    requiredTagIds: requiredTags.map((tag) => tag.id),
  };
};

/**
 * FROM and WHERE of the user's items that still need a decision, with `ri` as the item and `t` as its
 * transaction. The state is checked on every read, so an item disappears when its transaction is
 * categorized, tagged, linked or trashed anywhere in the app. A transfer is asked about on its
 * outgoing side only, so it takes one row.
 */
export const buildActiveItemsQuery = async ({ userId }: { userId: number }) => {
  const [config, defaultCategoryId] = await Promise.all([
    getReviewConfig({ userId }),
    getUserDefaultCategory({ id: userId }),
  ]);

  const sql = `
    FROM "ReviewItems" ri
    LEFT JOIN real_transactions t ON t.id = ri."transactionId"
    WHERE ri."userId" = :userId AND (
      (ri.type = '${REVIEW_ITEM_TYPE.newPayee}' AND :newPayees AND EXISTS (
        SELECT 1 FROM real_transactions pt
        WHERE pt."payeeId" = ri."payeeId"
          AND pt.time >= ri."createdAt" - INTERVAL '${MAX_TRANSACTION_AGE_DAYS} days'
          AND (pt."accountType" = '${ACCOUNT_TYPES.system}' OR to_char(pt.time AT TIME ZONE 'UTC', 'YYYY-MM-DD') >= (
            SELECT LEFT(COALESCE(
              pa."externalData"->'bankConnection'->>'linkedAt', pa."externalData"->'balanceHistory'->>'connectedAt', ''
            ), 10) FROM "Accounts" pa WHERE pa.id = pt."accountId"
          ))
      ))
      OR (t.id IS NOT NULL AND t."paymentParentId" IS NULL AND (
        (ri.type = '${REVIEW_ITEM_TYPE.syncedTransaction}' AND ${CHECKED_SOURCE_SQL}
          AND (t."transferNature" NOT IN ('${TRANSACTION_TRANSFER_NATURE.common_transfer}', '${TRANSACTION_TRANSFER_NATURE.transfer_to_loan}')
            OR ${REVIEWED_TRANSFER_SQL}))
        OR (ri.type = '${REVIEW_ITEM_TYPE.transferMatch}' AND ${REVIEWED_TRANSFER_SQL})
        OR (ri.type = '${REVIEW_ITEM_TYPE.assetPayment}' AND :assetPayments
          AND t."transferNature" = '${TRANSACTION_TRANSFER_NATURE.not_transfer}' AND t."linkedAssetId" IS NULL
          AND EXISTS (
            SELECT 1 FROM "Accounts" a
            WHERE a.id = ri."suggestedAccountId" AND a.status = '${ACCOUNT_STATUSES.active}'
              AND (a."accountCategory" <> '${ACCOUNT_CATEGORIES.loan}' OR (
                -- linkLoanPayments refuses these rows.
                NOT EXISTS (SELECT 1 FROM "TransactionSplits" s WHERE s."transactionId" = t.id)
                AND NOT EXISTS (SELECT 1 FROM "Transactions" leg WHERE leg."paymentParentId" = t.id)
              ))
          ))
        OR ((t."transferNature" = '${TRANSACTION_TRANSFER_NATURE.not_transfer}' OR ${REVIEWED_TRANSFER_SQL}) AND (
          (ri.type = '${REVIEW_ITEM_TYPE.uncategorized}' AND :uncategorized
            AND COALESCE(t."categoryId", :defaultCategoryId) = :defaultCategoryId AND t."categorizationMeta" IS NULL
            AND t.amount > (
              SELECT COALESCE(SUM(s.amount), 0) FROM "TransactionSplits" s WHERE s."transactionId" = t.id
            ))
          OR (ri.type = '${REVIEW_ITEM_TYPE.missingTags}' AND :checkTags
            AND t."transactionType" = 'expense'
            AND NOT EXISTS (
              SELECT 1 FROM "TransactionTags" tt WHERE tt."transactionId" = t.id AND tt."tagId" IN (:requiredTagIds)
            )
            AND NOT EXISTS (
              SELECT 1 FROM "TransactionSplits" s
              JOIN "TransactionSplitTags" st ON st."splitId" = s.id
              WHERE s."transactionId" = t.id AND st."tagId" IN (:requiredTagIds)
            ))
        ))
      ))
    )`;

  return {
    sql,
    replacements: {
      userId,
      ...config,
      checkTags: config.requiredTagIds.length > 0,
      requiredTagIds: config.requiredTagIds.length ? config.requiredTagIds : [NONEXISTENT_ID],
      defaultCategoryId: defaultCategoryId ?? NONEXISTENT_ID,
    },
  };
};
