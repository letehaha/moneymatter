import { api } from '@/api/_api';
import {
  ACCOUNT_TYPES,
  AMOUNT_FILTER_CURRENCY,
  FILTER_OPERATION,
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  TransactionModel,
  type CreateTransactionBody,
  type UpdateTransactionBody,
  type GetTransactionsResponse,
  type TransactionsSummaryResponse,
  type GetPlannedSummaryResponse,
  type LinkTransactionsBody,
  type UnlinkTransferTransactionsBody,
  type UnmatchTransactionResponse,
  type BulkTransferPreviewBody,
  type BulkTransferPreviewResponse,
  type BulkUpdateTransactionsBody,
  type BulkUpdateTransactionsResponse,
  type BulkDeleteTransactionsBody,
  type BulkDeleteTransactionsResponse,
  type ReconciliationRemoveBody,
  type ReconciliationActionResponse,
  type ReconciliationMergeBody,
  type ReconciliationRestoreBody,
  type ReconciliationRestoreResponse,
  type ReconciliationHistoryEvent,
  type StuckPendingItem,
  type CheckStuckPendingBody,
  type CheckStuckPendingResponse,
  type KeepAsBookedBody,
  type KeepAsBookedResponse,
  type GetRefundRecommendationsResponse,
  type GetTransferRecommendationsResponse,
  type BulkTransferScanBody,
  type BulkTransferScanResponse,
  type DismissTransferSuggestionBody,
  type ListTransferSuggestionDismissalsQuery,
  type ListTransferSuggestionDismissalsResponse,
  type RestoreTransferSuggestionBody,
  type GetTrashResponse,
  type TrashActionBody,
  type RestoreTrashResponse,
  type DeleteTrashResponse,
} from '@bt/shared/types';

const formatTransactionPayload = <T extends CreateTransactionBody | UpdateTransactionBody>(transaction: T): T => {
  const params = { ...transaction } as Record<string, unknown>;
  const timeFieldsToPatch = ['time'];

  timeFieldsToPatch.forEach((field) => {
    if (params[field]) params[field] = new Date(params[field] as string).toISOString();
  });

  return params as T;
};

// The client drops falsy query values, which would swallow e.g. `isPlanned: false`.
// Stringifying keeps the "exclude" intent on the wire.
const keepFalse = ({ value }: { value: boolean | undefined }) => (value === undefined ? undefined : String(value));

export const loadTransactions = async ({
  from,
  to,
  ...params
}: {
  /** Pagination row offset. */
  offset?: number;
  limit?: number;
  trackerIds?: string[];
  excludedTrackerIds?: string[];
  accountType?: ACCOUNT_TYPES;
  transactionType?: TRANSACTION_TYPES;
  accountIds?: string[];
  categoryIds?: string[];
  excludedCategoryIds?: string[];
  tagIds?: string[];
  excludedTagIds?: string[];
  payeeIds?: string[];
  categorizationSource?: string;
  /** Exact `categorizationMeta.categorizedAt` stamp — pairs with `categorizationSource` to fetch one AI run. */
  categorizedAt?: string;
  /** Exact `externalData.importDetails.batchId` stamp — filters to one import batch. */
  batchId?: string;
  /** Only rows linked to this asset or vehicle account. Empty for anyone but its owner. */
  linkedAssetId?: string;
  order?: SORT_DIRECTIONS;
  sortBy?: TRANSACTION_SORT_FIELD;
  excludeTransfer?: boolean;
  excludeRefunds?: boolean;
  /** Excludes transactions that are the refund side of a refund link (they cannot be linked again). */
  excludeRefundTxs?: boolean;
  /** With `excludeRefundTxs`: keep refunds linked to this transaction visible. */
  keepRefundsForTxId?: string;
  /** Excludes transactions that are the original side of a refund link. */
  excludeRefundedTxs?: boolean;
  /**
   * Local-day bounds of the entry being linked (both or neither). Rows before it may only be originals,
   * rows after it only refunds; `keepRefundsForTxId` names the entry so its own links stay listed.
   */
  refundPivotFrom?: string;
  refundPivotTo?: string;
  /** Hide transactions created by the balance-adjustment flow. */
  excludeBalanceAdjustments?: boolean;
  excludeAccountIds?: string[];
  transferFilter?: FILTER_OPERATION;
  refundFilter?: FILTER_OPERATION;
  /** Exact set of transferNature values to include. Supersedes transferFilter backend-side. */
  transferNatures?: TRANSACTION_TRANSFER_NATURE[];
  /** Date-range lower bound (inclusive). */
  from?: string;
  /** Date-range upper bound (inclusive). */
  to?: string;
  amountLte?: number;
  amountGte?: number;
  amountCurrency?: AMOUNT_FILTER_CURRENCY;
  /** Free text matched against note, payee name, tag names and the exact amount. Words are AND-ed. */
  search?: string;
  /** Case-insensitive substring match on the note field. Comma-separated terms are OR-ed. */
  noteSearch?: string;
  /** Adds `refundedAmount` (same-currency refunds) to each row and its splits. */
  includeRefundedAmount?: boolean;
  /**
   * Adds `transferTarget`, the portfolio or venture deal a transfer row moves money to or from, and `spending` on
   * loan payments that keep their principal out of spending.
   */
  includeTransferTarget?: boolean;
  /** Only rows the per-category totals count. Don't add `excludeTransfer`: it drops loan payments, which count. */
  statsOnly?: boolean;
  /** true = only planned rows, false = exclude them, absent = both. */
  isPlanned?: boolean;
  /** true = only rows with attachments, false = only rows without, absent = both. */
  hasAttachment?: boolean;
}): Promise<GetTransactionsResponse> => {
  return api.get('/transactions', {
    ...params,
    isPlanned: keepFalse({ value: params.isPlanned }),
    hasAttachment: keepFalse({ value: params.hasAttachment }),
    from: from ? new Date(from).toISOString() : undefined,
    to: to ? new Date(to).toISOString() : undefined,
  });
};

export type TransactionFilterParams = Omit<
  Parameters<typeof loadTransactions>[0],
  'offset' | 'limit' | 'order' | 'sortBy' | 'includeRefundedAmount' | 'includeTransferTarget' | 'statsOnly'
>;

export const loadTransactionsSummary = async (
  params: TransactionFilterParams,
): Promise<TransactionsSummaryResponse> => {
  return api.get('/transactions/summary', {
    ...params,
    isPlanned: keepFalse({ value: params.isPlanned }),
    hasAttachment: keepFalse({ value: params.hasAttachment }),
  });
};

export const loadPlannedSummary = async (): Promise<GetPlannedSummaryResponse> => {
  return api.get('/transactions/planned-summary');
};

export const loadTransactionsByTransferId = async (transferId: string): Promise<TransactionModel[]> => {
  return api.get(`/transactions/transfer/${transferId}`);
};

/** Single-tx fetch used by the edit dialog when the parent account isn't in the
 *  caller's local `accountsRecord` (typically the tracker-share-only case). The list
 *  endpoints skip `canEdit` to keep the common path cheap; this lookup exposes it
 *  for free from the already-resolved access result on the server. */
export const loadTransactionById = async ({ id }: { id: string }): Promise<TransactionModel | null> => {
  return api.get(`/transactions/${id}`);
};

export const loadTransactionsByIds = async ({ ids }: { ids: string[] }): Promise<TransactionModel[]> => {
  return api.get('/transactions/by-ids', { ids: ids.join(',') });
};

export const createTransaction = async (params: CreateTransactionBody) => {
  const formattedParams = formatTransactionPayload({
    transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    note: '',
    ...params,
  });

  return api.post('/transactions', formattedParams);
};

export const editTransaction = async ({ txId, ...rest }: UpdateTransactionBody & { txId: string }): Promise<void> => {
  const params = formatTransactionPayload(rest);

  await api.put(`/transactions/${txId}`, params);
};

export const deleteTransaction = async (txId: string): Promise<void> => {
  await api.delete(`/transactions/${txId}`);
};

export const unmatchTransaction = async ({ id }: { id: string }): Promise<UnmatchTransactionResponse> =>
  api.post(`/transactions/${id}/unmatch`);

export const linkTransactions = async (payload: LinkTransactionsBody): Promise<void> => {
  await api.put('/transactions/link', payload);
};

export const unlinkTransactions = async (payload: UnlinkTransferTransactionsBody): Promise<void> => {
  await api.put('/transactions/unlink', payload);
};

export const bulkUpdateTransactions = async (
  payload: BulkUpdateTransactionsBody,
): Promise<BulkUpdateTransactionsResponse> => {
  return api.put('/transactions/bulk', payload);
};

export const previewBulkTransfer = async (payload: BulkTransferPreviewBody): Promise<BulkTransferPreviewResponse> =>
  api.post('/transactions/bulk/transfer-preview', payload);

export const bulkDeleteTransactions = async (
  payload: BulkDeleteTransactionsBody,
): Promise<BulkDeleteTransactionsResponse> => {
  return api.post('/transactions/bulk-delete', payload);
};

export const loadTrash = async (): Promise<GetTrashResponse> => api.get('/transactions/trash');

export const restoreTrash = async (payload: TrashActionBody): Promise<RestoreTrashResponse> =>
  api.post('/transactions/trash/restore', payload);

export const deleteTrash = async (payload: TrashActionBody): Promise<DeleteTrashResponse> =>
  api.post('/transactions/trash/delete', payload);

export const reconciliationRemove = async (
  payload: ReconciliationRemoveBody,
): Promise<ReconciliationActionResponse> => {
  return api.post('/transactions/reconciliation/remove', payload);
};

export const reconciliationMerge = async (payload: ReconciliationMergeBody): Promise<ReconciliationActionResponse> => {
  return api.post('/transactions/reconciliation/merge', payload);
};

export const reconciliationRestore = async (
  payload: ReconciliationRestoreBody,
): Promise<ReconciliationRestoreResponse> => {
  return api.post('/transactions/reconciliation/restore', payload);
};

export const loadReconciliationHistory = async (): Promise<ReconciliationHistoryEvent[]> => {
  return api.get('/transactions/reconciliation/history');
};

export const loadStuckPending = async (): Promise<StuckPendingItem[]> => {
  return api.get('/transactions/reconciliation/stuck-pending');
};

export const checkStuckPending = async (payload: CheckStuckPendingBody): Promise<CheckStuckPendingResponse> => {
  return api.post('/transactions/reconciliation/stuck-pending/check', payload);
};

export const keepAsBooked = async (payload: KeepAsBookedBody): Promise<KeepAsBookedResponse> => {
  return api.post('/transactions/reconciliation/keep-as-booked', payload);
};

/** Which side of a refund link the current entry is: it refunds the picked rows, or they refund it. */
export type RefundRole = 'refund' | 'original';

export const loadRefundRecommendations = async (
  params: (
    | { transactionId: string }
    /** `transactionType` is the type of the entry being linked; the response holds the opposite type. */
    | { transactionType: TRANSACTION_TYPES; originAmount: number; accountId: string }
  ) & {
    includeRefundedAmount?: boolean;
    refundRole?: RefundRole;
    refundPivotFrom?: string;
    refundPivotTo?: string;
  },
): Promise<GetRefundRecommendationsResponse> => {
  return api.get('/transactions/refund-recommendations', params);
};

export const loadTransferRecommendations = async (
  params: { transactionId: string } | { transactionType: TRANSACTION_TYPES; originAmount: number; accountId: string },
): Promise<GetTransferRecommendationsResponse> => {
  return api.get('/transactions/transfer-recommendations', params);
};

export const bulkScanTransferRecommendations = async (
  params: BulkTransferScanBody,
): Promise<BulkTransferScanResponse> => {
  return api.post('/transactions/transfer-recommendations/bulk-scan', params);
};

export const dismissTransferSuggestion = async (params: DismissTransferSuggestionBody): Promise<void> => {
  await api.post('/transactions/transfer-recommendations/dismiss', params);
};

export const listTransferSuggestionDismissals = (
  params: ListTransferSuggestionDismissalsQuery,
): Promise<ListTransferSuggestionDismissalsResponse> =>
  api.get('/transactions/transfer-recommendations/dismissals', params);

export const restoreTransferSuggestion = async (payload: RestoreTransferSuggestionBody): Promise<void> => {
  await api.delete('/transactions/transfer-recommendations/dismissals', { data: payload });
};
