import {
  type RecordId,
  REVIEW_ITEM_TYPE,
  type ReviewItem,
  type ReviewItemType,
  type ReviewSummary,
} from '@bt/shared/types';
import { connection } from '@models/connection';
import PayeeAliases from '@models/payee-aliases.model';
import Payees from '@models/payees.model';
import Tags from '@models/tags.model';
import type Transactions from '@models/transactions.model';
import { findWithFilters } from '@models/transactions.model';
import { getPayeeStatsMap, type PayeeStatsRow } from '@services/payees/payee-stats';
import { getAccessibleAccountIdsForUser } from '@services/sharing/auth/get-accessible-account-ids.service';
import { attachPaymentParts } from '@services/transactions/payment-legs';
import { Op, QueryTypes } from 'sequelize';

import { buildActiveItemsQuery } from './active-items';

const SUBJECT_ID = 'COALESCE(ri."transactionId", ri."payeeId")';

type ReviewEntryRow =
  | { kind: 'transaction'; transaction: Transactions; items: ReviewItem[] }
  | { kind: 'payee'; payee: Payees; stats: PayeeStatsRow | null; items: ReviewItem[] };

/** Newest first: a transaction by its own time, a payee by when it was found. One row per entry. */
export const getReviewEntries = async ({
  userId,
  type,
  limit,
  offset,
}: {
  userId: number;
  type?: ReviewItemType;
  limit: number;
  offset: number;
}): Promise<ReviewEntryRow[]> => {
  const { sql, replacements } = await buildActiveItemsQuery({ userId });

  // A type filter picks the entries, and each still carries every open item it has.
  const subjects: { subjectId: RecordId; items: ReviewItem[] }[] = await connection.sequelize.query(
    `SELECT ${SUBJECT_ID} AS "subjectId",
       json_agg(json_strip_nulls(json_build_object(
         'id', ri.id, 'type', ri.type, 'suggestedAccountId', ri."suggestedAccountId"
       )) ORDER BY ri.id) AS items
     ${sql}
     GROUP BY 1
     ${type ? 'HAVING bool_or(ri.type = :type)' : ''}
     ORDER BY MAX(COALESCE(t.time, ri."createdAt")) DESC, 1 DESC
     LIMIT :limit OFFSET :offset`,
    { type: QueryTypes.SELECT, replacements: { ...replacements, type, limit, offset } },
  );
  if (!subjects.length) return [];
  const subjectIds = subjects.map((row) => row.subjectId);

  const accessibleAccountIds = await getAccessibleAccountIdsForUser({ userId });
  const [rows, payees, payeeStats] = await Promise.all([
    findWithFilters({
      planned: 'exclude',
      access: 'pre-scoped',
      accountIds: accessibleAccountIds,
      balanceAdjustments: 'include',
      completeness: 'all',
      where: { id: { [Op.in]: subjectIds } },
      fullShape: true,
    }),
    Payees.findAll({
      where: { id: subjectIds, userId },
      include: [
        { model: PayeeAliases, as: 'aliases' },
        { model: Tags, as: 'defaultTags', attributes: ['id'], through: { attributes: [] } },
      ],
    }),
    getPayeeStatsMap({ userId, payeeIds: subjectIds }),
  ]);
  const transactions = await attachPaymentParts({ transactions: rows, collapsed: true, accessibleAccountIds });
  const transactionById = new Map(transactions.map((tx) => [tx.id, tx]));
  const payeeById = new Map(payees.map((payee) => [payee.id, payee]));

  return subjects.flatMap(({ subjectId, items }): ReviewEntryRow[] => {
    const transaction = transactionById.get(subjectId);
    if (transaction) return [{ kind: 'transaction', transaction, items }];

    const payee = payeeById.get(subjectId);
    return payee ? [{ kind: 'payee', payee, stats: payeeStats.get(subjectId) ?? null, items }] : [];
  });
};

// ponytail: returns the whole queue; filter by ids when queues outgrow one response.
/** Every transaction and payee with an open item. A transfer is listed by its outgoing side only. */
export const getReviewSubjectIds = async ({ userId }: { userId: number }): Promise<RecordId[]> => {
  const { sql, replacements } = await buildActiveItemsQuery({ userId });

  const rows: { subjectId: RecordId }[] = await connection.sequelize.query(
    `SELECT DISTINCT ${SUBJECT_ID} AS "subjectId" ${sql}`,
    { type: QueryTypes.SELECT, replacements },
  );
  return rows.map((row) => row.subjectId);
};

export const getReviewSummary = async ({ userId }: { userId: number }): Promise<ReviewSummary> => {
  const { sql, replacements } = await buildActiveItemsQuery({ userId });

  const rows: { type: ReviewItemType | null; count: number }[] = await connection.sequelize.query(
    `SELECT ri.type, COUNT(DISTINCT ${SUBJECT_ID}) AS count
     ${sql}
     GROUP BY GROUPING SETS ((ri.type), ())`,
    { type: QueryTypes.SELECT, replacements },
  );
  const countOf = ({ type }: { type: ReviewItemType | null }) => rows.find((row) => row.type === type)?.count ?? 0;

  return {
    total: countOf({ type: null }),
    byType: Object.fromEntries(
      Object.values(REVIEW_ITEM_TYPE).map((type) => [type, countOf({ type })]),
    ) as ReviewSummary['byType'],
  };
};
