import { ACCOUNT_TYPES, REVIEW_ITEM_TYPE, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import { connection } from '@models/connection';
import Payees from '@models/payees.model';
import ReviewItems from '@models/review-items.model';
import { findTransactions } from '@models/transactions-query';
import type Transactions from '@models/transactions.model';
import { getConnectedDayStart } from '@services/accounts/seam';
import { isDeadlockError, retryOnDeadlock } from '@services/common/retry-on-deadlock';
import { runInSavepoint } from '@services/common/run-in-savepoint';
import { isTransactionActive } from '@services/common/with-transaction';
import { subDays } from 'date-fns';
import groupBy from 'lodash/groupBy';
import { Op } from 'sequelize';

import { MAX_TRANSACTION_AGE_DAYS, buildActiveItemsQuery } from './active-items';
import { suggestAssetPayments } from './suggest-asset-payments';

const TRANSACTION_ITEM_TYPES = [
  REVIEW_ITEM_TYPE.uncategorized,
  REVIEW_ITEM_TYPE.missingTags,
  REVIEW_ITEM_TYPE.syncedTransaction,
];

interface EnqueueParams {
  userId: number;
  /** Rows a sync or a file import just created. */
  transactionIds: string[];
  /** Both sides of every transfer the sync linked by itself. */
  autoLinkedIds?: ReadonlySet<string>;
  /** The rows were just split from a rejected transfer: asked about at any age, and not as newly synced. */
  isSplit?: boolean;
}

/** What a bank had before the account was connected arrives with the connection, not as news. */
const isBankHistory = ({ accountType, account, time }: Transactions) => {
  const connectedDay = accountType === ACCOUNT_TYPES.system ? null : getConnectedDayStart(account);
  return connectedDay !== null && time < connectedDay;
};

const enqueue = async ({ userId, transactionIds, autoLinkedIds = new Set(), isSplit }: EnqueueParams) => {
  const oldestAllowed = isSplit ? new Date(0) : subDays(new Date(), MAX_TRANSACTION_AGE_DAYS);
  const itemTypes = TRANSACTION_ITEM_TYPES.filter((type) => !isSplit || type !== REVIEW_ITEM_TYPE.syncedTransaction);
  const rows = await findTransactions({
    planned: 'exclude',
    access: { accountOwner: userId },
    balanceAdjustments: 'exclude',
    completeness: 'all',
    where: {
      [Op.or]: [
        { id: { [Op.in]: transactionIds }, time: { [Op.gte]: oldestAllowed } },
        { id: { [Op.in]: [...autoLinkedIds] } },
      ],
    },
    include: [
      { model: Payees, attributes: ['name'], required: false },
      { model: Accounts, attributes: ['externalData'] },
    ],
  });
  const isNews = (tx: Transactions) => tx.time >= oldestAllowed && !isBankHistory(tx);
  const created = new Set(transactionIds);
  const transactions = rows.filter((tx) => created.has(tx.id) && isNews(tx));

  const linkedSides = groupBy(
    rows.filter((tx) => autoLinkedIds.has(tx.id)),
    (tx) => tx.transferId,
  );
  const matchedTransfers = Object.values(linkedSides).flatMap((sides) =>
    sides.length === 2 && sides.some(isNews)
      ? sides.filter((tx) => tx.transactionType === TRANSACTION_TYPES.expense)
      : [],
  );

  const suggestions = await suggestAssetPayments({
    userId,
    transactions: transactions.filter((tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer),
  });

  await ReviewItems.bulkCreate(
    [
      ...transactions.flatMap((tx) => itemTypes.map((type) => ({ userId, type, transactionId: tx.id }))),
      ...matchedTransfers.map((tx) => ({ userId, type: REVIEW_ITEM_TYPE.transferMatch, transactionId: tx.id })),
      ...[...suggestions].map(([transactionId, suggestedAccountId]) => ({
        userId,
        type: REVIEW_ITEM_TYPE.assetPayment,
        transactionId,
        suggestedAccountId,
      })),
    ],
    { ignoreDuplicates: true },
  );
};

/**
 * Removes every item that needs no decision, including the ones just queued for rows that are fine
 * or for a type that is off. Items of a trashed row stay, because the row can be restored.
 */
const deleteResolvedItems = async ({ userId }: { userId: number }) => {
  const { sql, replacements } = await buildActiveItemsQuery({ userId });
  await connection.sequelize.query(
    `DELETE FROM "ReviewItems" WHERE "userId" = :userId AND id NOT IN (SELECT ri.id ${sql})
       AND NOT EXISTS (
         -- planned-ok: looks only for trashed rows, which the view hides
         SELECT 1 FROM "Transactions" trashed
         WHERE trashed.id = "ReviewItems"."transactionId" AND trashed."deletedAt" IS NOT NULL
       )`,
    { replacements },
  );
};

/** A failure is logged and never fails the sync or the import. */
export const enqueueTransactionsForReview = async ({
  userId,
  transactionIds,
  autoLinkedIds,
  isSplit,
}: EnqueueParams): Promise<void> => {
  if (!transactionIds.length && !autoLinkedIds?.size) return;

  try {
    // Inside a caller's transaction, a failed statement would otherwise abort it.
    await retryOnDeadlock({
      fn: () =>
        runInSavepoint(async () => {
          await enqueue({ userId, transactionIds, autoLinkedIds, isSplit });
          await deleteResolvedItems({ userId });
        }),
    });
  } catch (error) {
    // Only aborting the whole transaction releases its locks and lets the caller retry.
    if (isDeadlockError(error) && isTransactionActive()) throw error;
    logger.error(
      { message: 'Queueing transactions for review failed', error: error as Error },
      { code: 'REVIEW_ENQUEUE_FAILED', userId, transactionIds, autoLinkedIds: [...(autoLinkedIds ?? [])] },
    );
  }
};
