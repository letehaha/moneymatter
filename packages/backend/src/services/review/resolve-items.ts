import {
  ACCOUNT_CATEGORIES,
  type RecordId,
  REVIEW_ANSWER_BY_ITEM_TYPE,
  REVIEW_ITEM_TYPE,
  REVIEW_VERDICT,
  type ReviewDismissBody,
  type ReviewSaveBody,
} from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import Accounts from '@models/accounts.model';
import { connection } from '@models/connection';
import ReviewItems from '@models/review-items.model';
import { withTransaction } from '@services/common/with-transaction';
import { linkLoanPayments } from '@services/loans/link-loan-payments.service';
import { deletePayeeAndIgnoreFuture, updatePayee } from '@services/payees';
import { addTransactionsToTag } from '@services/tags/transaction-tags';
import { unlinkTransferTransactions } from '@services/transactions/transactions-linking/unlink-transfer-transactions';
import { updateTransaction } from '@services/transactions/update-transaction';
import { Op, QueryTypes } from 'sequelize';

import { buildActiveItemsQuery } from './active-items';
import { enqueueTransactionsForReview } from './enqueue-transactions';

/** Unknown ids are skipped: another tab may have dismissed them already. */
const toDismissFilter = ({ selection }: { selection: ReviewDismissBody }) => {
  if ('itemIds' in selection) return { id: selection.itemIds };
  if ('subjectIds' in selection) {
    return { [Op.or]: [{ transactionId: selection.subjectIds }, { payeeId: selection.subjectIds }] };
  }
  return selection.type ? { type: selection.type } : {};
};

export const dismissReviewItems = async ({ userId, selection }: { userId: number; selection: ReviewDismissBody }) => ({
  dismissedCount: await ReviewItems.destroy({ where: { userId, ...toDismissFilter({ selection }) } }),
});

const linkPayment = async ({
  userId,
  item,
  confirmOverpay,
}: {
  userId: number;
  item: ReviewItems;
  confirmOverpay?: boolean;
}) => {
  const account = await findOrThrowNotFound({
    query: Accounts.findOne({
      where: { id: item.suggestedAccountId!, userId },
      attributes: ['id', 'accountCategory'],
    }),
    message: t({ key: 'review.itemNotFound' }),
  });

  if (account.accountCategory === ACCOUNT_CATEGORIES.loan) {
    await linkLoanPayments({
      userId,
      accountId: account.id,
      transactionIds: [item.transactionId!],
      confirmOverpay,
    });
  } else {
    await updateTransaction({ id: item.transactionId!, userId, linkedAssetId: account.id });
  }
};

/**
 * Applies the answers for one entry, all or none. An answer to a question that no longer holds is
 * refused: the page may be stale, and acting on it would overwrite what the user did since.
 */
export const saveReviewAnswers = withTransaction(
  async ({ userId, itemIds, answers, confirmOverpay }: { userId: number } & ReviewSaveBody): Promise<void> => {
    // Locked so a double click waits here and then finds nothing.
    const items = await ReviewItems.findAll({ where: { id: itemIds, userId }, lock: true });
    const { sql, replacements } = await buildActiveItemsQuery({ userId });
    const active: { id: RecordId; transferId: string | null; categoryId: RecordId | null }[] =
      await connection.sequelize.query(`SELECT ri.id, t."transferId", t."categoryId" ${sql} AND ri.id IN (:itemIds)`, {
        type: QueryTypes.SELECT,
        replacements: { ...replacements, itemIds },
      });
    const open = items.filter(({ id }) => active.some((row) => row.id === id));
    const questions = open.flatMap((item) =>
      item.type === REVIEW_ITEM_TYPE.syncedTransaction ? [] : [{ item, answer: REVIEW_ANSWER_BY_ITEM_TYPE[item.type] }],
    );
    const { payeeId, transactionId } = open[0] ?? {};

    const isOpen = (answer: string) =>
      questions.some((question) => question.answer === answer) || (!!payeeId && answer === 'categoryId');
    const isOneEntry = open.every((item) => item.transactionId === transactionId && item.payeeId === payeeId);
    const { categoryId, tagId } = answers;
    const isTagRequired = !tagId || replacements.requiredTagIds.includes(tagId);
    if (!isOneEntry || !isTagRequired || !Object.keys(answers).every(isOpen)) {
      throw new NotFoundError({ message: t({ key: 'review.itemNotFound' }) });
    }

    if (payeeId) {
      if (answers.payee === REVIEW_VERDICT.reject) {
        await deletePayeeAndIgnoreFuture({ userId, payeeId });
        return;
      }
      if (categoryId) await updatePayee({ userId, id: payeeId, defaultCategoryId: categoryId });
    } else if (transactionId) {
      const { transferId, categoryId: currentCategoryId } = active[0]!;
      if (answers.payment === REVIEW_VERDICT.confirm) {
        const { item } = questions.find(({ answer }) => answer === 'payment')!;
        await linkPayment({ userId, item, confirmOverpay });
      }
      // Before the category: an edit of a linked transfer sets the category of the other side too.
      if (answers.transfer === REVIEW_VERDICT.reject) {
        const sides = await unlinkTransferTransactions({ userId, transferIds: [transferId!] });
        await enqueueTransactionsForReview({ userId, transactionIds: sides.map((tx) => tx.id), isSplit: true });
      }
      if (categoryId && categoryId !== currentCategoryId) {
        await updateTransaction({ id: transactionId, userId, categoryId });
      }
      if (tagId) await addTransactionsToTag({ userId, tagId, transactionIds: [transactionId] });
    }

    const answered = questions.filter(({ answer }) => answers[answer]).map(({ item }) => item);
    const done = answered.length === questions.length ? items : answered;
    await ReviewItems.destroy({ where: { id: done.map(({ id }) => id), userId } });
  },
);
