import {
  ACCOUNT_TYPES,
  AMOUNT_FILTER_CURRENCY,
  BLANK_FILTER_VALUE,
  CATEGORIZATION_SOURCE,
  FILTER_OPERATION,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import {
  bulkTargetFields,
  bulkTargetIssue,
  hasOneBulkTarget,
  toBulkTarget,
  toServiceFilters,
  transactionFiltersSchema,
} from '@controllers/transactions.controller/transaction-filters';
import { z } from 'zod';

const idOrBlank = z.union([recordId(), z.literal(BLANK_FILTER_VALUE)]);

/**
 * The fields of `transactionFilterFields` (the REST list, summary and bulk-action filters) as a
 * plain shape the SDK can publish. The REST fields preprocess comma-separated strings and
 * transform their output, which a published schema cannot describe, so each field is restated
 * here and the handler validates the arguments again with the REST schema. A unit test keeps
 * the two key sets equal.
 */
export const transactionFilterInput = {
  from: z.string().optional().describe('Start of the date range (ISO 8601 datetime in UTC, e.g. 2026-10-01T00:00:00Z)'),
  to: z.string().optional().describe('End of the date range (ISO 8601 datetime in UTC). Must not precede from'),
  transactionType: z.enum(TRANSACTION_TYPES).optional().describe('Only income, expense or transfer rows'),
  transferNatures: z
    .array(z.enum(TRANSACTION_TRANSFER_NATURE))
    .optional()
    .describe('Exact set of transfer natures to include. Replaces transferFilter and excludeTransfer when set'),
  accountType: z.enum(ACCOUNT_TYPES).optional().describe('Only rows on accounts of this type'),
  accountIds: z.array(recordId()).optional().describe('Only rows on these account IDs'),
  excludeAccountIds: z.array(recordId()).optional().describe('Leave out rows on these account IDs'),
  trackerIds: z.array(recordId()).optional().describe('Only rows linked to these tracker IDs'),
  excludedTrackerIds: z.array(recordId()).optional().describe('Leave out rows linked to these tracker IDs'),
  categoryIds: z.array(recordId()).optional().describe('Only rows in these category IDs'),
  excludedCategoryIds: z
    .array(recordId())
    .optional()
    .describe(
      'Leave out rows whose main category is one of these IDs (a parent hides its subcategories; split parts are not checked)',
    ),
  tagIds: z
    .array(idOrBlank)
    .optional()
    .describe(`Only rows with these tag IDs; "${BLANK_FILTER_VALUE}" matches rows with no tag`),
  excludedTagIds: z.array(recordId()).optional().describe('Leave out rows with these tag IDs'),
  payeeIds: z
    .array(idOrBlank)
    .optional()
    .describe(
      `Only rows with these payee (merchant) IDs; "${BLANK_FILTER_VALUE}" matches rows with no payee. get_payees resolves a name to an id`,
    ),
  amountGte: z.number().optional().describe('Minimum amount (positive decimal, see amountCurrency)'),
  amountLte: z.number().optional().describe('Maximum amount (positive decimal, see amountCurrency)'),
  amountCurrency: z
    .enum(AMOUNT_FILTER_CURRENCY)
    .optional()
    .describe(
      'Currency of the amount bounds: original (each row in its own currency, default) or base (your base currency)',
    ),
  noteSearch: z.string().optional().describe('Search the note: comma-separated terms'),
  search: z
    .string()
    .max(200)
    .optional()
    .describe(
      'Free text matched against note, payee name and tag names; a number also matches the exact amount, original or base currency. Every word must match',
    ),
  isPlanned: z
    .boolean()
    .optional()
    .describe('true: only your planned transactions; false: leave plans out. Omit for real rows plus your plans'),
  hasAttachment: z.boolean().optional().describe('true: only rows with attachments; false: only rows without'),
  excludeTransfer: z.boolean().optional().describe('Leave out transfers'),
  excludeRefunds: z.boolean().optional().describe('Leave out refunds'),
  excludeRefundTxs: z
    .boolean()
    .optional()
    .describe('Leave out the refund side of refund links; originals that carry refunds stay'),
  keepRefundsForTxId: recordId()
    .optional()
    .describe('With excludeRefundTxs or the refund pivot: keep the refund links of this transaction'),
  excludeRefundedTxs: z.boolean().optional().describe('Leave out originals that already carry a refund link'),
  refundPivotFrom: z
    .string()
    .optional()
    .describe(
      'Start of the local day of a transaction being refund-linked (ISO 8601 datetime), always paired with refundPivotTo: rows before that day (and same-day expenses) stay listed as possible originals, later rows as possible refunds',
    ),
  refundPivotTo: z
    .string()
    .optional()
    .describe('End of that local day (ISO 8601 datetime); pairs with refundPivotFrom'),
  excludeBalanceAdjustments: z.boolean().optional().describe('Leave out balance adjustments'),
  transferFilter: z
    .enum(FILTER_OPERATION)
    .optional()
    .describe('Transfers: include, exclude or only. Superseded by transferNatures'),
  refundFilter: z.enum(FILTER_OPERATION).optional().describe('Refunds: include, exclude or only'),
  categorizationSource: z.enum(CATEGORIZATION_SOURCE).optional().describe('How the category was assigned'),
  categorizedAt: z.string().optional().describe('Only rows categorized at this ISO 8601 datetime'),
  batchId: recordId().optional().describe('Only rows from this import batch'),
  linkedAssetId: recordId().optional().describe('Only rows linked to this asset or vehicle account of yours'),
};

/** The filters, validated by the schema the REST list and summary use and mapped for the service. */
export function parseTransactionFilters({ filters }: { filters: unknown }) {
  return toServiceFilters(transactionFiltersSchema.parse(filters));
}

/**
 * Whether a filter set narrows the selection at all, judged on the filters the REST schema
 * parsed (what `parseBulkTarget` returns), not on the arguments as sent: a value counts only
 * when it restricts the WHERE clause the service builds. So an empty or all-separator
 * `noteSearch` (the schema turns it into no terms), a blank `search`, an empty list, an exclude flag that is off,
 * the `all` operation (including one that overrides a legacy `excludeTransfer`/`excludeRefunds`
 * flag), a lone `keepRefundsForTxId` and the refund pivot bounds (they only decide which
 * refund-linked rows stay linkable) all select everything. REST lets a bulk action run with such
 * filters, which selects every transaction the caller owns; an AI client must not delete that
 * much by sending nothing that filters.
 */
export function hasNarrowingFilter({ filters }: { filters: ReturnType<typeof parseTransactionFilters> }): boolean {
  const hasItems = (list: readonly unknown[] | undefined) => !!list?.length;

  // The model lets the enum operation win over the legacy boolean, and `all` restricts nothing.
  const transferOperation = filters.transferFilter ?? (filters.excludeTransfer ? FILTER_OPERATION.exclude : undefined);
  const refundOperation = filters.refundFilter ?? (filters.excludeRefunds ? FILTER_OPERATION.exclude : undefined);
  const restrictsTransfers =
    hasItems(filters.transferNatures) || (transferOperation ?? FILTER_OPERATION.all) !== FILTER_OPERATION.all;
  const restrictsRefunds = (refundOperation ?? FILTER_OPERATION.all) !== FILTER_OPERATION.all;

  const hasList = [
    filters.accountIds,
    filters.excludeAccountIds,
    filters.trackerIds,
    filters.excludedTrackerIds,
    filters.categoryIds,
    filters.excludedCategoryIds,
    filters.tagIds,
    filters.excludedTagIds,
    filters.payeeIds,
    filters.noteSearch,
  ].some(hasItems);

  const hasValue = [
    filters.startDate,
    filters.endDate,
    filters.amountGte,
    filters.amountLte,
    filters.refAmountGte,
    filters.refAmountLte,
    filters.transactionType,
    filters.accountType,
    filters.categorizationSource,
    filters.categorizedAt,
    filters.batchId,
    filters.linkedAssetId,
    filters.search,
  ].some((value) => value !== undefined && value !== null);

  // A flag counts only when switched on. `false` on an exclude flag changes nothing, and `false` on
  // isPlanned or hasAttachment still keeps nearly every row, so it is no basis for a delete either.
  const hasFlag = [
    filters.isPlanned,
    filters.hasAttachment,
    filters.excludeRefundTxs,
    filters.excludeRefundedTxs,
    filters.excludeBalanceAdjustments,
  ].some((flag) => flag === true);

  return restrictsTransfers || restrictsRefunds || hasList || hasValue || hasFlag;
}

const bulkTargetSchema = z.object(bulkTargetFields).refine(hasOneBulkTarget, bulkTargetIssue);

/**
 * A bulk action's target, validated by the schema `POST /transactions/bulk-delete` uses: explicit
 * ids, or a selection of strict filters (an unknown key is refused, never dropped) less the
 * excluded ids.
 */
export function parseBulkTarget({
  transactionIds,
  filters,
  excludedIds,
}: {
  transactionIds?: string[];
  filters?: unknown;
  excludedIds?: string[];
}) {
  if (transactionIds !== undefined && excludedIds !== undefined) {
    throw new Error('"excludedIds" only applies together with "filters"');
  }

  return toBulkTarget(
    bulkTargetSchema.parse({
      transactionIds,
      selection: filters === undefined ? undefined : { filters, excludedIds },
    }),
  );
}
