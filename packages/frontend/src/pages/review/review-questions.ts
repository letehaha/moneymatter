import { type RecordId, REVIEW_ANSWER_BY_ITEM_TYPE, type ReviewEntry } from '@bt/shared/types';

export const getReviewQuestions = ({ items }: Pick<ReviewEntry, 'items'>) =>
  Object.entries(REVIEW_ANSWER_BY_ITEM_TYPE)
    .filter(([type]) => items.some((item) => item.type === type))
    .map(([, question]) => question);

export const getReviewEntryId = ({ entry }: { entry: ReviewEntry }): RecordId =>
  entry.kind === 'payee' ? entry.payee.id : entry.transaction.id;
