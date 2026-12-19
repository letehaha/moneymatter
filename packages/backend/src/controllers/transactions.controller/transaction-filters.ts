import {
  ACCOUNT_TYPES,
  AMOUNT_FILTER_CURRENCY,
  BLANK_FILTER_VALUE,
  CATEGORIZATION_SOURCE,
  FILTER_OPERATION,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { booleanQuery, dateBound, dateRange, recordId, withDateOrder } from '@common/lib/zod/custom-types';
import { Money } from '@common/types/money';
import { z } from 'zod';

const parseCommaSeparatedStrings = (value: string) =>
  value
    .split(',')
    .map((term) => term.trim())
    .filter(Boolean);

const idOrBlank = z.union([recordId(), z.literal(BLANK_FILTER_VALUE)]);

const csvArray = <T extends z.ZodTypeAny>({ item }: { item: T }) =>
  z.preprocess((val) => (typeof val === 'string' ? parseCommaSeparatedStrings(val) : val), z.array(item));

/** Which rows match, with no pagination, sorting or response-shape flags: shared by
 *  the list, its summary, and bulk actions targeting "everything matching". */
export const transactionFilterFields = {
  // Exact set of transferNature values to include. Supersedes transferFilter when present.
  transferNatures: csvArray({ item: z.enum(TRANSACTION_TRANSFER_NATURE) }).optional(),
  ...dateRange({ precision: 'datetime' }),
  transactionType: z.enum(TRANSACTION_TYPES).optional(),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  accountIds: csvArray({ item: recordId() }).optional(),
  trackerIds: csvArray({ item: idOrBlank }).optional(),
  excludedTrackerIds: csvArray({ item: recordId() }).optional(),
  tagIds: csvArray({ item: idOrBlank }).optional(),
  excludedTagIds: csvArray({ item: recordId() }).optional(),
  categoryIds: csvArray({ item: recordId() }).optional(),
  excludedCategoryIds: csvArray({ item: recordId() }).optional(),
  payeeIds: csvArray({ item: idOrBlank }).optional(),
  excludeAccountIds: csvArray({ item: recordId() }).optional(),
  excludeTransfer: booleanQuery().optional(),
  excludeRefunds: booleanQuery().optional(),
  // Excludes the refund side of refund links; originals that carry refunds stay.
  excludeRefundTxs: booleanQuery().optional(),
  // With excludeRefundTxs: keep refunds linked to this transaction visible.
  keepRefundsForTxId: recordId().optional(),
  // Excludes originals that already carry a refund link.
  excludeRefundedTxs: booleanQuery().optional(),
  // Local-day bounds of the transaction being linked, always as a pair: rows before them
  // (and same-day expenses) must still be linkable as originals, later rows as refunds.
  // keepRefundsForTxId names that transaction so its own links don't exclude their rows.
  refundPivotFrom: dateBound({ precision: 'datetime' }).optional(),
  refundPivotTo: dateBound({ precision: 'datetime' }).optional(),
  excludeBalanceAdjustments: booleanQuery().optional(),
  // Absent = both, true = only with attachments, false = only without.
  hasAttachment: booleanQuery().optional(),
  // Absent = both, true = only planned, false = exclude planned.
  isPlanned: booleanQuery().optional(),
  transferFilter: z.enum(FILTER_OPERATION).optional(),
  refundFilter: z.enum(FILTER_OPERATION).optional(),
  // Amount filters accept decimals from API
  amountLte: z.preprocess((val) => Number(val), z.number().positive()).optional(),
  amountGte: z.preprocess((val) => Number(val), z.number().positive()).optional(),
  amountCurrency: z.enum(AMOUNT_FILTER_CURRENCY).optional(),
  noteSearch: z
    .string()
    .optional()
    .refine((val) => val !== '[object Object]', {
      message: 'Invalid noteSearch value: received object instead of string',
    })
    .transform((val) => {
      if (!val || val === '') return undefined;
      return parseCommaSeparatedStrings(val);
    }),
  // Free text matched against note, payee name, tag names, or exact amount; words are AND-ed.
  search: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((val) => val || undefined),
  categorizationSource: z.enum(CATEGORIZATION_SOURCE).optional(),
  categorizedAt: z.iso.datetime().optional(),
  batchId: recordId().optional(),
  linkedAssetId: recordId().optional(),
};

export const isAmountRangeOrdered = (data: { amountGte?: number; amountLte?: number }) =>
  !data.amountGte || !data.amountLte || data.amountGte <= data.amountLte;

export const amountRangeIssue = {
  message: 'amountGte must be less than or equal to amountLte',
  path: ['amountGte'],
};

export const isRefundPivotPaired = (data: { refundPivotFrom?: string; refundPivotTo?: string }) =>
  (data.refundPivotFrom === undefined) === (data.refundPivotTo === undefined);

export const refundPivotPairIssue = {
  message: 'refundPivotFrom and refundPivotTo must be provided together',
  path: ['refundPivotFrom'],
};

export const transactionFiltersSchema = withDateOrder(
  z
    .object(transactionFilterFields)
    .refine(isAmountRangeOrdered, amountRangeIssue)
    .refine(isRefundPivotPaired, refundPivotPairIssue),
);

const toMoney = (value: number | undefined) => (value !== undefined ? Money.fromDecimal(value) : undefined);

/**
 * The endpoints speak the shared request vocabulary (`from`/`to` date range, decimal
 * amounts); the transactions model date-filters on `startDate`/`endDate` and compares
 * amounts as `Money`. Both are mapped here, at the HTTP boundary.
 */
export const toServiceFilters = <
  T extends {
    from?: string;
    to?: string;
    amountGte?: number;
    amountLte?: number;
    amountCurrency?: AMOUNT_FILTER_CURRENCY;
  },
>({
  from,
  to,
  amountGte,
  amountLte,
  amountCurrency,
  ...rest
}: T) => {
  const inBaseCurrency = amountCurrency === AMOUNT_FILTER_CURRENCY.base;

  return {
    ...rest,
    startDate: from,
    endDate: to,
    amountGte: inBaseCurrency ? undefined : toMoney(amountGte),
    amountLte: inBaseCurrency ? undefined : toMoney(amountLte),
    refAmountGte: inBaseCurrency ? toMoney(amountGte) : undefined,
    refAmountLte: inBaseCurrency ? toMoney(amountLte) : undefined,
  };
};

/** A bulk action targets either explicit ids or everything matching the list filters. */
export const bulkTargetFields = {
  transactionIds: z.array(recordId()).min(1, 'At least one transaction ID required').optional(),
  selection: z
    .object({
      // Strict: an unknown key silently dropped here would widen a destructive action.
      filters: withDateOrder(
        z
          .object(transactionFilterFields)
          .strict()
          .refine(isAmountRangeOrdered, amountRangeIssue)
          .refine(isRefundPivotPaired, refundPivotPairIssue),
      ),
      excludedIds: z.array(recordId()).optional().default([]),
    })
    .optional(),
};

export const bulkTransferSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('account'), accountId: recordId() }),
  z.object({ kind: z.literal('out_of_wallet') }),
  z.object({ kind: z.literal('portfolio'), portfolioId: recordId(), affectsCash: z.boolean().optional() }),
]);

export const hasOneBulkTarget = (data: { transactionIds?: unknown; selection?: unknown }) =>
  (data.transactionIds === undefined) !== (data.selection === undefined);

export const bulkTargetIssue = { message: 'Provide either transactionIds or selection, not both' };

/** The validated bulk target, with its filters mapped for the service layer. */
export const toBulkTarget = ({
  transactionIds,
  selection,
}: {
  transactionIds?: string[];
  selection?: { filters: z.infer<typeof transactionFiltersSchema>; excludedIds: string[] };
}) => ({
  transactionIds,
  selection: selection && { filters: toServiceFilters(selection.filters), excludedIds: selection.excludedIds },
});
