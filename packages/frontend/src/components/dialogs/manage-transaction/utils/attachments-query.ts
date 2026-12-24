import { loadTransactionAttachments } from '@/api/attachments';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';

/** Enable it only with an id: a row that isn't saved yet has no list to load. */
export const attachmentsQuery = ({ transactionId }: { transactionId: string | undefined }) => ({
  queryKey: [...VUE_QUERY_CACHE_KEYS.transactionAttachments, transactionId],
  queryFn: () => loadTransactionAttachments({ transactionId: transactionId! }),
});
