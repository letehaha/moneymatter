import type {
  RecordId,
  ReviewDismissBody,
  ReviewEntry,
  ReviewItemType,
  ReviewSaveBody,
  ReviewSummary,
} from '@bt/shared/types';
import type { TransactionApiResponse } from '@root/serializers/transactions.serializer';
import type { dismissReviewItems as apiDismissReviewItems } from '@services/review/resolve-items';

import { makeRequest } from './common';

export async function getReviewEntries<R extends boolean | undefined = undefined>({
  type,
  limit,
  offset,
  raw,
}: { type?: ReviewItemType; limit?: number; offset?: number; raw?: R } = {}) {
  return makeRequest<ReviewEntry<TransactionApiResponse>[], R>({
    method: 'get',
    url: '/review',
    payload: { ...(type && { type }), ...(limit !== undefined && { limit }), ...(offset !== undefined && { offset }) },
    raw,
  });
}

export async function getReviewSummary<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<ReviewSummary, R>({ method: 'get', url: '/review/summary', raw });
}

export async function getReviewSubjectIds<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<RecordId[], R>({ method: 'get', url: '/review/subjects', raw });
}

export async function dismissReviewItems<R extends boolean | undefined = undefined>({
  payload,
  raw,
}: {
  payload: ReviewDismissBody;
  raw?: R;
}) {
  return makeRequest<Awaited<ReturnType<typeof apiDismissReviewItems>>, R>({
    method: 'post',
    url: '/review/dismiss',
    payload,
    raw,
  });
}

export async function saveReviewAnswers<R extends boolean | undefined = undefined>({
  payload,
  raw,
}: {
  payload: ReviewSaveBody;
  raw?: R;
}) {
  return makeRequest<undefined, R>({ method: 'post', url: '/review/save', payload, raw });
}
