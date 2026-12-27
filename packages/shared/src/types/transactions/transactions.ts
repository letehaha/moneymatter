import type { ACCOUNT_TYPES } from '../accounts';
import type { EmbeddedCategoryModel } from '../categories';
import type { CategorizationMeta } from '../categorization';
import type { CurrencyMeta } from '../currencies';
import type { EntityLogoFields } from '../entity-logo';
import type { ImportSource } from '../import-export/core';
import { RecordId } from '../record-id';
import type { TagModel } from '../tags';

export enum PAYMENT_TYPES {
  bankTransfer = 'bankTransfer',
  voucher = 'voucher',
  webPayment = 'webPayment',
  cash = 'cash',
  mobilePayment = 'mobilePayment',
  creditCard = 'creditCard',
  debitCard = 'debitCard',
}

/**
 * Sortable fields for the transactions list. Name-based fields sort by the
 * related record's name (resolved backend-side via subquery), not by id.
 */
export enum TRANSACTION_SORT_FIELD {
  time = 'time',
  refAmount = 'refAmount',
  accountName = 'accountName',
  categoryName = 'categoryName',
  payeeName = 'payeeName',
  note = 'note',
  categorizationSource = 'categorizationSource',
  createdAt = 'createdAt',
}

export enum TRANSACTION_TYPES {
  income = 'income',
  expense = 'expense',
}

/** Pseudo-id accepted alongside real ids in `payeeIds` / `tagIds` list filters:
 * matches rows where the field is not set. */
export const BLANK_FILTER_VALUE = 'blank';

export enum FILTER_OPERATION {
  all = 'all',
  exclude = 'exclude',
  only = 'only',
}

/** Which amount the min/max amount filter compares: the transaction's own amount or its base-currency value. */
export enum AMOUNT_FILTER_CURRENCY {
  original = 'original',
  base = 'base',
}

// Stored like that in the DB as well
export enum TRANSACTION_TRANSFER_NATURE {
  not_transfer = 'not_transfer',
  common_transfer = 'transfer_between_user_accounts',
  transfer_out_wallet = 'transfer_out_wallet',
  transfer_to_portfolio = 'transfer_to_portfolio',
  transfer_to_venture = 'transfer_to_venture',
  transfer_to_loan = 'transfer_to_loan',
}

export interface TransactionSplitModel {
  id: RecordId;
  transactionId: RecordId;
  userId: number;
  categoryId: RecordId;
  amount: number;
  refAmount: number;
  note: string | null;
  category?: EmbeddedCategoryModel;
  /** The split's own tags; the transaction's `tags` apply to every split on top of these. */
  tags?: Pick<TagModel, 'id' | 'name' | 'color' | 'icon'>[];
  /** Same-currency refunds linked to this split. Set on list reads with `includeRefundedAmount` and on each refund link's `originalTransaction` splits. */
  refundedAmount?: number;
}

/**
 * Frozen identity of a transaction's original creator. Populated only when the creator's
 * Users row is being deleted – at that point we copy the last-known username/avatar before
 * the FK SET NULL nulls `Transactions.userId`. Lets the frontend render
 * "alice (deleted)" on shared-account transactions whose creator is gone instead of
 * an anonymous "Unknown user" placeholder.
 */
export interface TransactionCreatorSnapshot {
  userId: number;
  username: string;
  avatar: string | null;
}

export interface TransactionLocation {
  latitude: number;
  longitude: number;
}

export interface TransactionModel {
  id: RecordId;
  amount: number;
  // Amount in base currency
  refAmount: number;
  note: string;
  /** Link to an order page, booking confirmation, receipt, etc. http(s) only. */
  externalUrl: string | null;
  /** Order number, invoice number, booking reference, etc. */
  externalReference: string | null;
  /** Where the purchase happened. */
  location: TransactionLocation | null;
  time: Date;
  userId: number;
  /** See `TransactionCreatorSnapshot`. NULL on every row except when the creator's
   *  account is deleted; backfill is intentionally skipped (no historical
   *  user-deletes are retroactively recoverable). */
  creatorSnapshot: TransactionCreatorSnapshot | null;
  transactionType: TRANSACTION_TYPES;
  paymentType: PAYMENT_TYPES;
  accountId: RecordId;
  categoryId: RecordId;
  currencyCode: string;
  accountType: ACCOUNT_TYPES;
  refCurrencyCode: string;

  // is transaction transfer?
  transferNature: TRANSACTION_TRANSFER_NATURE;
  // (hash, used to connect two transactions)
  transferId: RecordId;

  originalId: string; // Stores the original id from external source
  externalData: object; // JSON of any addition fields
  // balance: number;
  // hold: boolean;
  // receiptId: RecordId;
  commissionRate: number; // should be comission calculated as refAmount
  refCommissionRate: number; // should be comission calculated as refAmount
  cashbackAmount: number; // add to unified
  originalAmount: number | null;
  originalCurrencyCode: string | null;
  refundLinked: boolean;
  /** Same-currency refunds linked to this tx, in its currency. Set on list reads with `includeRefundedAmount` and on each refund link's `originalTransaction`. */
  refundedAmount?: number;
  /** Present on the list endpoint only; absent on create/update responses. */
  hasAttachments?: boolean;
  /** Decimals, symbol and kind of the account currency as the account owner defines them; list and detail reads. */
  currencyMeta?: CurrencyMeta;
  isPlanned: boolean;
  /** Keeps the row out of the reports without removing it from the ledger. */
  excludeFromStats: boolean;
  /** Asset or vehicle account this income or expense is about. Informational: never changes its value. */
  linkedAssetId: RecordId | null;
  /** Leaves a linked row out of its asset's money in and out totals. Always false without a link. */
  excludeFromAssetTotals: boolean;
  /**
   * False on the cash leg of a same-currency loan payment: only the part above the principal (the
   * loan leg) counts as spending. True on any row that isn't a loan-payment cash leg; the transfer
   * create and update paths reset a cross-currency payment to true.
   */
  countPrincipalAsSpending: boolean;
  /** On the loan leg of a same-currency loan payment: its interest part. Null when not split. */
  interestAmount: number | null;
  /** Serializer-derived: set when a bank transaction merged into this row while it was planned. */
  plannedMerge?: { mergedAt: string } | null;
  /** Serializer-derived: set while a bank transaction is merged into this row the user typed by hand. Null after an unlink. */
  manualMatch?: { matchedAt: string } | null;
  /** Serializer-derived, sent only when true: the row corrects the account's balance, so it is neither income nor spending. */
  isBalanceAdjustment?: boolean;
  /** List and detail reads: a balance adjustment the server refuses to edit or delete (bank account, from the seam on). */
  isLockedBalanceAdjustment?: boolean;
  /** Serializer-derived: the bank has not booked this row yet. */
  isPending?: boolean;
  /** Serializer-derived, on a valuation: the value, in the account currency, the account holds at the end of `valueDate`. */
  valueSetTo: number | null;
  /** Serializer-derived, on a valuation: the yyyy-MM-dd UTC date it holds for. */
  valueDate: string | null;
  /** Metadata about how this transaction was categorized */
  categorizationMeta?: CategorizationMeta | null;
  /** Linked Payee. Null when no Payee resolved (raw merchant missing/unmatched). */
  payeeId?: RecordId | null;
  /**
   * Stops background Payee auto-linking from touching this row.
   *
   * Two auto-linkers run on every bank sync: the inline matcher that reads
   * the raw merchant string, and a fuzzy post-sync pass that re-tries
   * unlinked rows against the user's Payees + aliases. Both filter on
   * `payeeLocked = false`, so locked rows are invisible to them.
   *
   * Flips to `true` automatically when the user assigns or clears the
   * Payee in the UI. Prevents the next sync from undoing manual edits.
   *
   * Example: user sets a tx to Payee "Netflix Premium". Bank re-syncs the
   * same row with merchant "NETFLIX.COM"; without the lock the matcher
   * would revert it to plain "Netflix".
   *
   * `(payeeLocked: true, payeeId: null)` is valid – means "user deliberately
   * chose no payee here; don't auto-link one." Lock does not affect user
   * edits, categorization rules, or any other column.
   */
  payeeLocked?: boolean;
  /** Present on transaction read endpoints; absent on create/update responses. */
  splits?: TransactionSplitModel[];
  /** Present on transaction read endpoints; absent on create/update responses. */
  tags?: TagModel[];
  /**
   * List reads under a category or tag filter, on a split transaction: the part of `amount`
   * (`matchedRefAmount`: of `refAmount`) booked to the parts that match the filter. `null`
   * when no such filter is active or the transaction has no splits; the full amount applies.
   */
  matchedAmount?: number | null;
  matchedRefAmount?: number | null;
  /** Present on transaction read endpoints; absent on create/update responses.
   *  transactionCount is the group's full membership size, not the members in the fetch window. */
  transactionGroups?: Array<{ id: RecordId; name: string; transactionCount: number }>;
  /** Who attached this tx to the tracker: the recipient who attached it, else the tracker owner
   *  (also for rule and AI links). Present on tracker-scoped tx fetches; absent elsewhere.
   *  With several trackers in scope, one link row decides both this and `addedByRule`. */
  addedBy?: { id: number; username: string; avatar: string | null } | null;
  /** Tracker-scoped fetches only: the tracker's rules linked this row (`addedBy` is then the owner). */
  addedByRule?: boolean;
  /** Whether the caller has write access to this row. Set by list endpoints so the UI
   *  can render an inert details dialog (vs an edit form) when the row is visible –
   *  typically via a tracker share – but not editable. Absent on write-result payloads
   *  and internal fetches; absent ⇒ "unknown / fall back to opportunistic UI". */
  canEdit?: boolean;
  /** Set on the legs of a multi-account payment (every row but the main); points at its main row. */
  paymentParentId?: RecordId | null;
  /** List and detail reads: every row of the multi-account payment this row is part of, main first. */
  paymentParts?: TransactionPaymentPart[];
  /** Lists that hide the legs: the main row stands for the whole payment, and this is its sum. */
  paymentTotal?: number;
  /** List reads with `includeTransferTarget`: the caller's portfolio or venture deal the row moves money to or from; null when there is none. */
  transferTarget?: TransactionTransferTarget | null;
  /**
   * List reads with `includeTransferTarget`, on a loan payment with `countPrincipalAsSpending` false:
   * the parts of `amount` and `refAmount` above the principal.
   */
  spending?: { amount: number; refAmount: number };
  /** Timestamp when the record was created (defaults to transaction time for existing records) */
  createdAt: Date;
  /** Timestamp when the record was last updated */
  updatedAt: Date;
}

export const TRANSFER_TARGET_KINDS = { portfolio: 'portfolio', venture: 'venture' } as const;

export type TransactionTransferTarget = EntityLogoFields & {
  kind: (typeof TRANSFER_TARGET_KINDS)[keyof typeof TRANSFER_TARGET_KINDS];
  id: RecordId;
  name: string;
  isDeleted: boolean;
};

export type GetTransactionsResponse = TransactionModel[];

/** One account's pending planned rows, aggregated. Deltas are decimals, income minus
 *  expenses — `plannedDelta` in the account currency, `refPlannedDelta` in the base one. */
export interface PlannedSummaryEntry {
  accountId: RecordId;
  currencyCode: string;
  plannedDelta: number;
  refPlannedDelta: number;
  count: number;
  /** ISO datetime of the furthest-out plan on the account. */
  latestTime: string;
}

export type GetPlannedSummaryResponse = PlannedSummaryEntry[];

/** Totals over every transaction matching the list filters, in base currency decimals.
 *  A transfer whose two legs both match counts once; transfers stay out of income/expense/net. */
export interface TransactionsSummaryResponse {
  count: number;
  income: number;
  expense: number;
  net: number;
  transfers: number;
}

/** Bulk target "everything matching these list filters, minus `excludedIds`". */
export interface BulkFilterSelection {
  /** The same query params the transactions list was fetched with. */
  filters: Record<string, unknown>;
  excludedIds?: string[];
}

/** A bulk action targets explicit ids or a filter selection, never both. */
export type BulkTarget =
  | { transactionIds: string[]; selection?: never }
  | { selection: BulkFilterSelection; transactionIds?: never };

export interface SplitInput {
  categoryId: RecordId;
  amount: number;
  note?: string | null;
  /** Omitted keeps the tags of the transaction's current split in the same category; `[]` clears them. */
  tagIds?: string[];
}

/**
 * One row of a multi-account payment. `amount` is in the row's own `currencyCode`;
 * `paymentAmount` is its share in the main row's currency. `isLinked` marks an existing
 * transaction that was linked in, as opposed to a row the payment created.
 */
export interface TransactionPaymentPart {
  transactionId: RecordId;
  accountId: RecordId;
  amount: number;
  currencyCode: string;
  paymentAmount: number;
  isLinked: boolean;
}

/**
 * The other rows of a multi-account payment; the main row keeps `accountId` and `amount`.
 * With `transactionId` it names an existing row: a current part, or a transaction to link
 * (whose `amount` can't change). Without it a new row is created on `accountId`.
 * `paymentAmount` (main row's currency) is required when the row's currency differs from the main's.
 */
export type PaymentLegInput =
  | { transactionId: RecordId; accountId?: never; amount?: number; paymentAmount?: number }
  | { transactionId?: never; accountId: RecordId; amount: number; paymentAmount?: number };

export const MAX_PAYMENT_LEGS = 4;

/**
 * The other side's own details on a two-leg transfer. Sending the object, even empty, stops the
 * main side's details from being copied onto it; a field left out keeps what that side has.
 */
export interface OppositeLegDetails {
  note?: string | null;
  externalUrl?: string | null;
  externalReference?: string | null;
  location?: TransactionLocation | null;
  paymentType?: TransactionModel['paymentType'];
  categoryId?: RecordId | null;
  payeeId?: RecordId | null;
  tagIds?: string[] | null;
  excludeFromStats?: boolean;
}

/** A purchase a refund pays back. `amount` is the share of the refund; omitted means the whole refund. */
export interface RefundTargetInput {
  txId: RecordId;
  splitId?: RecordId | null;
  amount?: number | null;
}

export interface CreateTransactionBody {
  amount: TransactionModel['amount'];
  note?: TransactionModel['note'];
  externalUrl?: string;
  externalReference?: string;
  location?: TransactionLocation | null;
  time: string;
  transactionType: TransactionModel['transactionType'];
  paymentType?: TransactionModel['paymentType'];
  accountId: TransactionModel['accountId'];
  categoryId?: TransactionModel['categoryId'];
  destinationAccountId?: TransactionModel['accountId'];
  destinationAmount?: TransactionModel['amount'];
  destinationTransactionId?: RecordId;
  commissionRate?: TransactionModel['commissionRate'];
  transferNature?: TransactionModel['transferNature'];
  // When transaction is being created, it can be marked as a refund for another transaction
  refundForTxId?: RecordId;
  // When refunding a split specifically (required when original tx has splits)
  refundForSplitId?: RecordId;
  // Share of this refund linked to `refundForTxId`, in this tx currency; omitted means the whole refund
  refundForAmount?: number;
  // Links the new refund to several purchases. Cannot be combined with `refundForTxId`.
  refundsTargets?: RefundTargetInput[];
  // Optional splits for multi-category transactions
  splits?: SplitInput[];
  // Optional tag IDs to associate with the transaction
  tagIds?: string[];
  /** Pre-resolved Payee — typically null for manual creates; set by provider sync. */
  payeeId?: RecordId | null;
  /** True when the caller wants future syncs to leave this row's Payee link alone. */
  payeeLocked?: boolean;
  isPlanned?: boolean;
  /** Keeps the row out of the reports without removing it from the ledger. */
  excludeFromStats?: boolean;
  linkedAssetId?: RecordId | null;
  /**
   * Loan payment in the loan currency only: false leaves the principal out of spending. Omitted
   * takes the loan's own setting when the payer owns the loan, else true; ignored on any other
   * transaction.
   */
  countPrincipalAsSpending?: boolean;
  /**
   * Interest part of a loan payment in the loan currency, stored on its loan leg. Refused on any
   * other transaction and with `destinationTransactionId`.
   */
  loanInterest?: number;
  /** Run the user's automations on a manual-account row; off by default. For API integrations. */
  applyAutomations?: boolean;
  /** Files the row under the day's import batch of this source; ignored for a planned row. */
  importSource?: ImportSource.messageImport;
  originalAmount?: number;
  /** Any ISO 4217 code; it does not have to be connected to the user. */
  originalCurrencyCode?: string;
  paymentLegs?: PaymentLegInput[];
  /** Two-leg transfers only; refused with `destinationTransactionId`. */
  oppositeLeg?: OppositeLegDetails;
}

export interface UpdateTransactionBody {
  amount?: TransactionModel['amount'];
  destinationAmount?: TransactionModel['amount'];
  destinationTransactionId?: TransactionModel['id'];
  note?: TransactionModel['note'];
  /** `null` clears the field. */
  externalUrl?: string | null;
  externalReference?: string | null;
  location?: TransactionLocation | null;
  time?: string;
  transactionType?: TransactionModel['transactionType'];
  paymentType?: TransactionModel['paymentType'];
  accountId?: TransactionModel['accountId'];
  destinationAccountId?: TransactionModel['accountId'];
  /** `null` clears the category, on a two-leg transfer only. */
  categoryId?: TransactionModel['categoryId'] | null;
  transferNature?: TransactionModel['transferNature'];
  // Pass tx id if you want to mark which tx it refunds
  refundsTxId?: RecordId | null;
  // When refunding a split specifically (required when original tx has splits)
  refundsSplitId?: RecordId | null;
  // Tx ids that refund the source tx. `amount` is the share of that refund, null for the whole one;
  // a bare id or a missing amount keeps the share of an existing link.
  refundedByTxIds?: (RecordId | { txId: RecordId; amount?: number | null })[] | null;
  // Splits this refund across several purchases; `amount` is the share of this tx each one covers.
  // A missing amount means the whole tx and is allowed only for a single target.
  refundsTargets?: RefundTargetInput[] | null;
  // Optional splits for multi-category transactions (null to clear all splits)
  splits?: SplitInput[] | null;
  // Optional tag IDs to associate with the transaction (null to clear all tags)
  tagIds?: string[] | null;
  payeeId?: RecordId | null;
  payeeLocked?: boolean;
  isPlanned?: boolean;
  /** Keeps the row out of the reports without removing it from the ledger. */
  excludeFromStats?: boolean;
  /** `null` unlinks, undefined leaves the link untouched. */
  linkedAssetId?: RecordId | null;
  /** Needs a link; a changed `linkedAssetId` resets it to false. */
  excludeFromAssetTotals?: boolean;
  /** Loan payment in the loan currency only: false leaves the principal out of spending. Ignored otherwise. */
  countPrincipalAsSpending?: boolean;
  /**
   * Loan payment in the loan currency only; a value is refused on any other transaction and with
   * `destinationTransactionId`. Omitted keeps the stored interest, `null` clears it. Moving the
   * payment to a loan in another currency clears it.
   */
  loanInterest?: number | null;
  /** Send both fields as `null` to clear the pair. */
  originalAmount?: number | null;
  originalCurrencyCode?: string | null;
  /** Replaces the payment's other accounts; `null` or `[]` turns it back into a single-account row. */
  paymentLegs?: PaymentLegInput[] | null;
  /** Two-leg transfers only; refused with `destinationTransactionId`. */
  oppositeLeg?: OppositeLegDetails;
}

export const BULK_UPDATE_TAG_MODES = ['add', 'replace', 'remove'] as const;
export type BulkUpdateTagMode = (typeof BULK_UPDATE_TAG_MODES)[number];

/** Where a bulk edit moves the money. For an income row it is where the money came from. */
export type BulkTransferTarget =
  | { kind: 'account'; accountId: RecordId }
  | { kind: 'out_of_wallet' }
  | {
      kind: 'portfolio';
      portfolioId: RecordId;
      /** `false` links the rows without moving the portfolio's cash. */
      affectsCash?: boolean;
    };

export type BulkTransferPreviewBody = BulkTarget & { transfer: BulkTransferTarget };

export interface BulkTransferPreviewResponse {
  convertibleCount: number;
}

export type BulkUpdateTransactionsBody = BulkTarget & {
  categoryId?: RecordId;
  tagIds?: string[];
  tagMode?: BulkUpdateTagMode;
  note?: string;
  // Nullable: explicit `null` clears the Payee, undefined leaves it untouched.
  payeeId?: RecordId | null;
  excludeFromStats?: boolean;
  transfer?: BulkTransferTarget;
};

export interface BulkUpdateTransactionsResponse {
  updatedCount: number;
  updatedIds: string[];
  /** Present when the request had a `transfer`. */
  transferredCount?: number;
}

export type BulkDeleteTransactionsBody = BulkTarget;

export interface BulkDeleteTransactionsResponse {
  deletedCount: number;
  deletedIds: string[];
  /** Selected rows that cannot go to Trash (payment, portfolio or venture links) and were left untouched. */
  skippedIds: string[];
}

// Refund Recommendations
export type GetRefundRecommendationsResponse = TransactionModel[];

/**
 * A bank transaction merges into a planned or hand-typed one only when their dates are at
 * most this many days apart. The frontend uses it to flag plans whose window has passed.
 */
export const PLANNED_MATCH_WINDOW_DAYS = 7;

/** `POST /transactions/:id/unmatch`: the user's row as they typed it, and the bank row created again beside it. */
export interface UnmatchTransactionResponse {
  transaction: TransactionModel;
  bankTransaction: TransactionModel;
}
