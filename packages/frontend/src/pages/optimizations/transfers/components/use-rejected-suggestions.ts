import { listTransferSuggestionDismissals } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { useOffsetHistoryQuery } from '@/composable/use-offset-history-query';
import type { TransferSuggestionDismissal } from '@bt/shared/types';

export const useRejectedSuggestions = () =>
  useOffsetHistoryQuery<TransferSuggestionDismissal>({
    queryKey: VUE_QUERY_CACHE_KEYS.transferSuggestionDismissals,
    fetchPage: async ({ limit, offset }) => {
      const { items, total } = await listTransferSuggestionDismissals({ limit, offset });
      return { items, totalCount: total };
    },
  });
