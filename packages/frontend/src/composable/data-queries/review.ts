import { dismissReviewItems, loadReviewEntries, loadReviewSubjectIds, loadReviewSummary } from '@/api/review';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { useInvalidatingMutation } from '@/composable/data-queries/use-invalidating-mutation';
import type { ReviewItemType } from '@bt/shared/types';
import { useInfiniteQuery, useQuery } from '@tanstack/vue-query';
import { type MaybeRefOrGetter, computed, toValue } from 'vue';

const PAGE_SIZE = 30;

export const useReviewSummary = ({ enabled = true }: { enabled?: MaybeRefOrGetter<boolean> } = {}) =>
  useQuery({
    queryKey: VUE_QUERY_CACHE_KEYS.reviewSummary,
    queryFn: loadReviewSummary,
    enabled,
  });

/** Ids of the transactions and payees that wait for review. */
export const useReviewSubjectIds = () =>
  useQuery({
    queryKey: VUE_QUERY_CACHE_KEYS.reviewSubjects,
    queryFn: loadReviewSubjectIds,
    select: (ids) => new Set(ids),
  });

export const useReviewEntries = ({ type }: { type: MaybeRefOrGetter<ReviewItemType | undefined> }) =>
  useInfiniteQuery({
    queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.reviewEntries, toValue(type)] as const),
    // The type comes from the key: a refetch of several pages can outlive a tab switch.
    queryFn: ({ pageParam, queryKey }) =>
      loadReviewEntries({
        type: queryKey[3],
        limit: PAGE_SIZE,
        offset: pageParam,
      }),
    // A cached tab would flash items answered in another tab, or claim to be empty.
    gcTime: 0,
    initialPageParam: 0,
    getNextPageParam: (lastPage, _pages, lastOffset) =>
      lastPage.length < PAGE_SIZE ? undefined : lastOffset + PAGE_SIZE,
  });

export const useDismissReviewItems = () =>
  useInvalidatingMutation({
    mutationFn: dismissReviewItems,
    mutationKey: VUE_QUERY_CACHE_KEYS.review,
    invalidateKeys: [VUE_QUERY_CACHE_KEYS.review],
    networkMode: 'always',
    errorKey: 'review.errors.dismiss',
  });
