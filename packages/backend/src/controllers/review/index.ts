import {
  REVIEW_DISMISS_MAX_ITEMS,
  REVIEW_ITEM_TYPE,
  REVIEW_VERDICT,
  type ReviewAnswers,
  type ReviewEntry,
  type ReviewListQuery,
  type ReviewSaveBody,
} from '@bt/shared/types';
import { recordId, uniqueRecordIds } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { paginationFields } from '@controllers/helpers/pagination';
import { serializePayeeWithStats } from '@controllers/payees/serializer';
import { serializeTransaction, type TransactionApiResponse } from '@root/serializers/transactions.serializer';
import { attachTransactionCurrencyMeta } from '@services/currencies/effective-currency';
import { getReviewEntries, getReviewSubjectIds, getReviewSummary } from '@services/review/get-review';
import { dismissReviewItems, saveReviewAnswers } from '@services/review/resolve-items';
import { z } from 'zod';

const listSchema = z.object({
  query: z.object({
    type: z.enum(REVIEW_ITEM_TYPE).optional(),
    limit: paginationFields.limit,
    offset: paginationFields.offset,
  }) satisfies z.ZodType<ReviewListQuery>,
});

export const listReviewEntries = createController(listSchema, async ({ user, query }) => {
  const entries = await getReviewEntries({ userId: user.id, ...query });

  await attachTransactionCurrencyMeta({
    transactions: entries.map((entry) => (entry.kind === 'transaction' ? entry.transaction : null)),
  });

  const data = entries.map(
    (entry): ReviewEntry<TransactionApiResponse> =>
      entry.kind === 'transaction'
        ? { kind: entry.kind, items: entry.items, transaction: serializeTransaction(entry.transaction) }
        : { kind: entry.kind, items: entry.items, payee: serializePayeeWithStats(entry) },
  );
  return { data };
});

export const reviewSummary = createController(z.object({}), async ({ user }) => ({
  data: await getReviewSummary({ userId: user.id }),
}));

export const reviewSubjects = createController(z.object({}), async ({ user }) => ({
  data: await getReviewSubjectIds({ userId: user.id }),
}));

const dismissSchema = z.object({
  body: z.union([
    z.strictObject({ itemIds: uniqueRecordIds({ min: 1, max: REVIEW_DISMISS_MAX_ITEMS }) }),
    z.strictObject({ subjectIds: uniqueRecordIds({ min: 1, max: REVIEW_DISMISS_MAX_ITEMS }) }),
    z.strictObject({ all: z.literal(true), type: z.enum(REVIEW_ITEM_TYPE).optional() }),
  ]),
});

export const dismissReview = createController(dismissSchema, async ({ user, body }) => ({
  data: await dismissReviewItems({ userId: user.id, selection: body }),
}));

const answersSchema = z.strictObject({
  payee: z.enum(REVIEW_VERDICT).optional(),
  transfer: z.enum(REVIEW_VERDICT).optional(),
  payment: z.enum(REVIEW_VERDICT).optional(),
  categoryId: recordId().optional(),
  tagId: recordId().optional(),
}) satisfies z.ZodType<ReviewAnswers>;

const saveSchema = z.object({
  body: z.object({
    itemIds: uniqueRecordIds({ min: 1, max: REVIEW_DISMISS_MAX_ITEMS }),
    answers: answersSchema.refine((answers) => Object.values(answers).some(Boolean)),
    confirmOverpay: z.boolean().optional(),
  }) satisfies z.ZodType<ReviewSaveBody>,
});

export const saveReview = createController(saveSchema, async ({ user, body }) => {
  await saveReviewAnswers({ userId: user.id, ...body });
});
