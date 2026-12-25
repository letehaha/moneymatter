import {
  type Equals,
  type Expect,
  ImportSource,
  MAX_PAYMENT_LEGS,
  type OppositeLegDetails,
  PAYMENT_TYPES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  isTwoLegTransfer,
} from '@bt/shared/types';
import { clearableRecordId, currencyCode, externalUrl, recordId } from '@common/lib/zod/custom-types';
import { z } from 'zod';

// Amount fields carry decimals (e.g. 100.50); services round them to the currency's decimals.

// Zero is allowed: a register entry can exist without ever moving money (a
// Microsoft Money voided cheque), and such rows must stay editable.
export const nonNegativeAmountSchema = () => z.number().nonnegative('Amount must be 0 or greater');

// For amounts that carry no meaning at zero: a transfer leg that moves nothing,
// a fee that costs nothing, a split that holds no share of its parent.
export const positiveAmountSchema = () => z.number().positive('Amount must be greater than 0');

// A year below 2000 is always a fat-fingered date ("26" for 2026): no ledger
// predates 2000, and such dates poison exchange-rate lookups.
const MIN_TRANSACTION_TIME = new Date('2000-01-01T00:00:00.000Z');

export const transactionTimeSchema = () =>
  z.iso.datetime({ message: 'Invalid ISO date string' }).refine((time) => new Date(time) >= MIN_TRANSACTION_TIME, {
    message: 'Transaction time cannot be before 2000-01-01',
  });

const splitSchema = z.object({
  categoryId: recordId(),
  amount: positiveAmountSchema(),
  note: z.string().max(100, 'Split note must not exceed 100 characters').nullish(),
  tagIds: z.array(recordId()).max(20, 'Maximum 20 tags allowed').optional(),
});

const paymentLegSchema = z.union([
  z
    .object({
      transactionId: recordId(),
      amount: positiveAmountSchema().optional(),
      paymentAmount: positiveAmountSchema().optional(),
    })
    .strict(),
  z
    .object({
      accountId: recordId(),
      amount: positiveAmountSchema(),
      paymentAmount: positiveAmountSchema().optional(),
    })
    .strict(),
]);

const paymentLegsSchema = z.array(paymentLegSchema).max(MAX_PAYMENT_LEGS);

export const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const transactionDetailFieldsSchema = {
  externalUrl: externalUrl().nullish(),
  externalReference: z.string().max(255, 'The reference must not exceed 255 characters.').nullish(),
  location: locationSchema.nullish(),
};

const noteSchema = () => z.string().max(1000, 'The string must not exceed 1000 characters.').nullish();
const tagIdsSchema = () => z.array(recordId()).max(20, 'Maximum 20 tags allowed');

const oppositeLegSchema = z
  .object({
    note: noteSchema(),
    ...transactionDetailFieldsSchema,
    paymentType: z.enum(PAYMENT_TYPES).optional(),
    categoryId: clearableRecordId(),
    payeeId: clearableRecordId(),
    tagIds: tagIdsSchema().nullish(),
    excludeFromStats: z.boolean().optional(),
  })
  .strict();

/** @public exported only so the assertion isn't flagged as unused. */
export type OppositeLegSchemaKeysAreInSync = Expect<
  Equals<keyof z.infer<typeof oppositeLegSchema>, keyof OppositeLegDetails>
>;

const refundsTargetsSchema = z
  .array(
    z.object({
      txId: recordId(),
      splitId: recordId().nullish(),
      amount: positiveAmountSchema().nullish(),
    }),
  )
  .min(1)
  .refine((targets) => new Set(targets.map((target) => target.txId)).size === targets.length, {
    message: "Each transaction can appear only once in 'refundsTargets'",
  });

export const createTransactionBodyShape = {
  amount: nonNegativeAmountSchema(),
  commissionRate: positiveAmountSchema().optional(),
  note: noteSchema(),
  ...transactionDetailFieldsSchema,
  time: transactionTimeSchema().optional(),
  transactionType: z.enum(TRANSACTION_TYPES),
  paymentType: z.enum(PAYMENT_TYPES).optional(),
  accountId: recordId(),
  destinationAmount: nonNegativeAmountSchema().optional(),
  destinationAccountId: recordId().optional(),
  destinationTransactionId: recordId().optional(),
  categoryId: z.union([recordId(), z.undefined()]),
  transferNature: z.enum(TRANSACTION_TRANSFER_NATURE),
  refundForTxId: recordId().optional(),
  refundForSplitId: recordId().optional(),
  refundForAmount: positiveAmountSchema().optional(),
  refundsTargets: refundsTargetsSchema.optional(),
  splits: z.array(splitSchema).max(10, 'Maximum 10 splits allowed').optional(),
  tagIds: tagIdsSchema().optional(),
  payeeId: clearableRecordId(),
  payeeLocked: z.boolean().optional(),
  isPlanned: z.boolean().optional().default(false),
  excludeFromStats: z.boolean().optional().default(false),
  linkedAssetId: clearableRecordId(),
  countPrincipalAsSpending: z.boolean().optional(),
  loanInterest: nonNegativeAmountSchema().optional(),
  applyAutomations: z.boolean().optional().default(false),
  // Any other value is dropped, not refused: a newer client must still be able to create the row.
  importSource: z.literal(ImportSource.messageImport).optional().catch(undefined),
  originalAmount: nonNegativeAmountSchema().optional(),
  originalCurrencyCode: currencyCode().optional(),
  paymentLegs: paymentLegsSchema.optional(),
  oppositeLeg: oppositeLegSchema.optional(),
};

export const createTransactionBodySchema = z
  .object(createTransactionBodyShape)
  .refine(
    (data) =>
      !(
        data.transferNature &&
        data.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer &&
        (data.refundForTxId || data.refundsTargets)
      ),
    {
      message: `Non-${TRANSACTION_TRANSFER_NATURE.not_transfer} cannot be used in "transferNature" when "refundForTxId" or "refundsTargets" is used`,
      path: ['transferNature'],
    },
  )
  .refine((data) => !(data.refundForSplitId && !data.refundForTxId), {
    message: '"refundForSplitId" can only be provided when "refundForTxId" is specified',
    path: ['refundForSplitId', 'refundForTxId'],
  })
  .refine((data) => !(data.refundForAmount !== undefined && !data.refundForTxId), {
    message: '"refundForAmount" can only be provided when "refundForTxId" is specified',
    path: ['refundForAmount', 'refundForTxId'],
  })
  .refine((data) => !(data.refundForTxId && data.refundsTargets), {
    message: '"refundForTxId" and "refundsTargets" cannot be used together',
    path: ['refundForTxId', 'refundsTargets'],
  })
  .refine(
    (data) => {
      if (data.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet) {
        return !(data.accountId && data.destinationAccountId);
      }
      return true;
    },
    {
      message: `"accountId" and "destinationAccountId" cannot be used both when "${TRANSACTION_TRANSFER_NATURE.transfer_out_wallet}" is provided`,
      path: ['accountId', 'destinationAccountId'],
    },
  )
  .refine(
    // Loan payments only link via destinationAccountId, never destinationTransactionId.
    (data) => !(data.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan && data.destinationTransactionId),
    {
      message: `"${TRANSACTION_TRANSFER_NATURE.transfer_to_loan}" cannot be combined with "destinationTransactionId" - loan payments are created via "destinationAccountId" only`,
      path: ['transferNature', 'destinationTransactionId'],
    },
  )
  .refine(
    (data) => {
      if (isTwoLegTransfer(data.transferNature) && data.destinationTransactionId) {
        return !(data.destinationAccountId || data.destinationAmount !== undefined);
      }
      return true;
    },
    {
      message: `When "destinationTransactionId" is provided for a two-leg transfer (${TRANSACTION_TRANSFER_NATURE.common_transfer} / ${TRANSACTION_TRANSFER_NATURE.transfer_to_loan}), other fields should not be present`,
      path: ['destinationAccountId', 'destinationAmount', 'destinationTransactionId'],
    },
  )
  .refine(
    (data) => {
      if (isTwoLegTransfer(data.transferNature) && !data.destinationTransactionId) {
        return !!data.destinationAccountId && data.destinationAmount !== undefined;
      }
      return true;
    },
    {
      message: `For two-leg transfers (${TRANSACTION_TRANSFER_NATURE.common_transfer} / ${TRANSACTION_TRANSFER_NATURE.transfer_to_loan}) without "destinationTransactionId" - "destinationAccountId" and "destinationAmount" must be provided`,
      path: ['destinationAccountId', 'destinationAmount', 'destinationTransactionId'],
    },
  )
  .refine(
    (data) => {
      if (data.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer && data.categoryId === undefined) {
        return false;
      }
      return true;
    },
    {
      message: "'categoryId' is required for non-transfer transactions.",
      path: ['categoryId', 'transferNature'],
    },
  )
  .refine(
    (data) => {
      if (typeof data.commissionRate === 'number' && data.amount < data.commissionRate) {
        return false;
      }
      return true;
    },
    {
      message: "'commissionRate' cannot be greater than 'amount",
      path: ['commissionRate', 'amount'],
    },
  )
  .refine(
    (data) => {
      // Splits are not allowed on transfer transactions
      if (data.splits && data.splits.length > 0 && data.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer) {
        return false;
      }
      return true;
    },
    {
      message: 'Splits cannot be added to transfer transactions',
      path: ['splits', 'transferNature'],
    },
  )
  .refine((data) => (data.originalAmount === undefined) === (data.originalCurrencyCode === undefined), {
    message: '"originalAmount" and "originalCurrencyCode" must be provided together',
    path: ['originalAmount', 'originalCurrencyCode'],
  })
  .refine(
    (data) => !(data.originalAmount !== undefined && data.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer),
    {
      message: 'Original currency metadata cannot be added to transfer transactions',
      path: ['originalAmount', 'transferNature'],
    },
  );

export const updateTransactionBodyShape = {
  amount: nonNegativeAmountSchema().optional(),
  destinationAmount: nonNegativeAmountSchema().optional(),
  note: noteSchema(),
  ...transactionDetailFieldsSchema,
  time: transactionTimeSchema().optional(),
  transactionType: z.enum(TRANSACTION_TYPES).optional(),
  paymentType: z.enum(PAYMENT_TYPES).optional(),
  accountId: recordId().optional(),
  destinationAccountId: recordId().optional(),
  destinationTransactionId: recordId().optional(),
  categoryId: clearableRecordId(),
  transferNature: z.enum(TRANSACTION_TRANSFER_NATURE).optional(),
  refundedByTxIds: z
    .array(z.union([recordId(), z.object({ txId: recordId(), amount: positiveAmountSchema().nullish() })]))
    .nullish(),
  refundsTxId: recordId().nullish(),
  refundsSplitId: recordId().nullish(),
  refundsTargets: refundsTargetsSchema.nullish(),
  splits: z.array(splitSchema).max(10, 'Maximum 10 splits allowed').nullish(),
  tagIds: tagIdsSchema().nullish(),
  payeeId: clearableRecordId(),
  payeeLocked: z.boolean().optional(),
  isPlanned: z.boolean().optional(),
  excludeFromStats: z.boolean().optional(),
  linkedAssetId: clearableRecordId(),
  excludeFromAssetTotals: z.boolean().optional(),
  countPrincipalAsSpending: z.boolean().optional(),
  loanInterest: nonNegativeAmountSchema().nullable().optional(),
  originalAmount: nonNegativeAmountSchema().nullable().optional(),
  originalCurrencyCode: currencyCode().nullable().optional(),
  paymentLegs: paymentLegsSchema.nullish(),
  oppositeLeg: oppositeLegSchema.optional(),
};

export const updateTransactionBodySchema = z
  .object(updateTransactionBodyShape)
  .refine((data) => !(data.refundsSplitId && !data.refundsTxId), {
    message: '"refundsSplitId" can only be provided when "refundsTxId" is specified',
    path: ['refundsSplitId', 'refundsTxId'],
  })
  .refine(
    (data) =>
      [data.refundedByTxIds, data.refundsTxId, data.refundsTargets].filter((field) => field !== undefined).length <= 1,
    { message: "Only one of 'refundedByTxIds', 'refundsTxId' and 'refundsTargets' can be provided" },
  )
  .refine(
    (data) =>
      !data.refundedByTxIds ||
      new Set(data.refundedByTxIds.map((item) => (typeof item === 'string' ? item : item.txId))).size ===
        data.refundedByTxIds.length,
    {
      message: "Each transaction can appear only once in 'refundedByTxIds'",
      path: ['refundedByTxIds'],
    },
  )
  .refine(
    // Loan payments only link via destinationAccountId, never destinationTransactionId.
    (data) => !(data.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan && data.destinationTransactionId),
    {
      message: `"${TRANSACTION_TRANSFER_NATURE.transfer_to_loan}" cannot be combined with "destinationTransactionId" - loan payments are created via "destinationAccountId" only`,
      path: ['transferNature', 'destinationTransactionId'],
    },
  )
  .refine(
    (data) => {
      if (isTwoLegTransfer(data.transferNature) && data.destinationTransactionId) {
        return !(data.destinationAccountId || data.destinationAmount !== undefined);
      }
      return true;
    },
    {
      message: `When "destinationTransactionId" is provided for a two-leg transfer (${TRANSACTION_TRANSFER_NATURE.common_transfer} / ${TRANSACTION_TRANSFER_NATURE.transfer_to_loan}), other fields should not be present`,
      path: ['destinationAccountId', 'destinationAmount', 'destinationTransactionId'],
    },
  )
  // The service checks the destination fields when a tx becomes a transfer: an edit of an existing pair may omit them.
  .refine(
    (data) => {
      // Splits are not allowed on transfer transactions
      if (data.splits && data.splits.length > 0) {
        // Explicit transfer via transferNature
        if (data.transferNature && data.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer) {
          return false;
        }
        // Implicit transfer via destination fields
        if (data.destinationAccountId || data.destinationAmount !== undefined || data.destinationTransactionId) {
          return false;
        }
      }
      return true;
    },
    {
      message: 'Splits cannot be added to transfer transactions',
      path: ['splits', 'transferNature'],
    },
  )
  .refine(
    (data) =>
      (data.originalAmount === undefined) === (data.originalCurrencyCode === undefined) &&
      (data.originalAmount === null) === (data.originalCurrencyCode === null),
    {
      message: '"originalAmount" and "originalCurrencyCode" must be set, or cleared, together',
      path: ['originalAmount', 'originalCurrencyCode'],
    },
  )
  .refine(
    (data) => {
      if (data.originalAmount == null) return true;
      if (data.transferNature && data.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer) return false;
      return !(data.destinationAccountId || data.destinationAmount !== undefined || data.destinationTransactionId);
    },
    {
      message: 'Original currency metadata cannot be added to transfer transactions',
      path: ['originalAmount', 'transferNature'],
    },
  );
