import { api } from '@/api/_api';
import type { ReviewDismissBody, ReviewEntry, ReviewListQuery, ReviewSaveBody, ReviewSummary } from '@bt/shared/types';

export const loadReviewEntries = async (params: ReviewListQuery): Promise<ReviewEntry[]> => api.get('/review', params);

export const loadReviewSummary = async (): Promise<ReviewSummary> => api.get('/review/summary');

export const dismissReviewItems = async (selection: ReviewDismissBody): Promise<{ dismissedCount: number }> =>
  api.post('/review/dismiss', selection);

export const saveReviewAnswers = async (body: ReviewSaveBody): Promise<void> => api.post('/review/save', body);
