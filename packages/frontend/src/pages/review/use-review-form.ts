import { saveReviewAnswers } from '@/api/review';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { PAYEES_SCOPE_KEYS } from '@/composable/data-queries/payees';
import { useDismissReviewItems } from '@/composable/data-queries/review';
import { useInvalidatingMutation } from '@/composable/data-queries/use-invalidating-mutation';
import { API_ERROR_CODES, type ReviewAnswers, type ReviewEntry } from '@bt/shared/types';
import { pick } from 'lodash-es';
import { computed, ref } from 'vue';

import { getReviewQuestions } from './review-questions';

/** The choices made for one item. They stay after a failed save, whose error is shown here. */
export const useReviewForm = ({ entry }: { entry: () => ReviewEntry }) => {
  const answers = ref<ReviewAnswers>({});
  const itemIds = () => entry().items.map((item) => item.id);
  const dismiss = useDismissReviewItems();
  const saveAnswers = useInvalidatingMutation({
    mutationFn: saveReviewAnswers,
    mutationKey: VUE_QUERY_CACHE_KEYS.review,
    invalidateKeys: [],
    // A save is refused when the item was already answered elsewhere, so the list is refreshed then too.
    invalidateOnSettleKeys: [
      [VUE_QUERY_GLOBAL_PREFIXES.transactionChange],
      ...(entry().kind === 'payee' ? [...PAYEES_SCOPE_KEYS, VUE_QUERY_CACHE_KEYS.payeesIgnoredNames] : []),
    ],
    errorKey: 'review.errors.save',
    networkMode: 'always',
    silentErrorCodes: [API_ERROR_CODES.loanPaymentOverpayConfirmationRequired],
  });

  return {
    answers,
    isBusy: computed(() => dismiss.isPending.value || saveAnswers.isPending.value),
    skip: () => dismiss.mutate({ itemIds: itemIds() }),
    save: async ({ confirmOverpay }: { confirmOverpay?: boolean } = {}) => {
      // A refresh can close a question whose choice is still in the form.
      const open = entry().kind === 'payee' ? answers.value : pick(answers.value, getReviewQuestions(entry()));
      await saveAnswers.mutateAsync({ itemIds: itemIds(), answers: open, confirmOverpay });
      answers.value = {};
    },
  };
};
