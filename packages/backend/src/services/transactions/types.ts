import { ACCOUNT_TYPES, PAYMENT_TYPES, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import type { ImportSource, OppositeLegDetails, TransactionLocation } from '@bt/shared/types';
import { Money } from '@common/types/money';
import * as Transactions from '@models/transactions.model';

import type { PaymentLegParam } from './payment-legs';
import { SplitInput } from './splits/types';

export type CreateTransactionParams = Omit<
  Transactions.CreateTransactionPayload,
  | 'refAmount'
  | 'transferId'
  | 'currencyCode'
  | 'refCurrencyCode'
  | 'accountType'
  | 'paymentType'
  | 'definitionOwnerUserId'
> & {
  /** Falls back to the account's `defaultPaymentType`, then `bankTransfer`. */
  paymentType?: PAYMENT_TYPES;
  /**
   * Provider and importer code declares the type it syncs into. Leaving it out marks the row
   * as user-typed: the create path then reads the real type off the account, and rejects a
   * non-planned row on a provider account. No HTTP or MCP schema accepts it.
   */
  accountType?: ACCOUNT_TYPES;
  destinationAmount?: Money;
  destinationAccountId?: string;
  destinationTransactionId?: string;
  /** Purchases the new refund pays back; an omitted `amount` means the whole refund (single target only). */
  refundsTargets?: { txId: string; splitId?: string; amount?: Money }[];
  splits?: SplitInput[];
  tagIds?: string[];
  /**
   * Raw merchant string supplied by a bank-data provider (Monobank `counterName`,
   * SimpleFIN `payee`, EnableBanking debtor/creditor name, LunchFlow `merchant`).
   * When set and the row isn't `payeeLocked` and no `payeeId` was explicitly
   * provided, the create path runs Payee extraction and links + auto-categorizes
   * via `payee_rule` if applicable.
   */
  rawMerchantName?: string | null;
  /**
   * true means the provided `categoryId` is an explicit per-row/user-mapped
   * choice (not a fallback default), so it wins over a linked Payee's
   * `enforce`/`hint` categorization; inert when no `categoryId` is provided.
   *
   * Off by default: manual-entry and bank-sync rows let an `enforce` Payee
   * override a passed `categoryId`. Only CSV / Wallet import opts in, where the
   * mapped-column category is the source of truth.
   */
  categoryIdIsExplicit?: boolean;
  /**
   * Let this row confirm a matching planned transaction instead of inserting a new one.
   * Service-only: no HTTP or MCP schema accepts it, so external callers can't trigger merges.
   * Set by incremental bank sync and imports; never by manual creation or historical backfill.
   */
  matchPlanned?: boolean;
  /** Service-only, default true: lets an incoming bank row merge into a hand-typed row it reports. */
  matchManual?: boolean;
  /**
   * Run the user's automations on a system-account row. Off by default so a hand-typed
   * entry is never overridden; API integrations posting bank data opt in per request.
   */
  applyAutomations?: boolean;
  /**
   * Files the row under the day's import batch of this source, so import history lists it and can
   * undo it. Ignored for a planned row, which cannot carry an import stamp.
   */
  importSource?: ImportSource.messageImport;
  /** The other accounts of a multi-account payment; the main row keeps `accountId` and `amount`. */
  paymentLegs?: PaymentLegParam[];
  /** Loan payment in the loan currency only; omitted takes the loan's own setting when the payer owns the loan, else true. */
  countPrincipalAsSpending?: boolean;
  /**
   * Interest part of a loan payment in the loan currency, stored on the loan leg. A value is refused
   * on any other transaction and with `destinationTransactionId`.
   */
  loanInterest?: Money | null;
  /** The other side's own details on a two-leg transfer; without it that side copies the main one. */
  oppositeLeg?: OppositeLegDetails;
};

interface UpdateParams {
  id: string;
  userId: number;
  amount?: Money;
  note?: string | null;
  externalUrl?: string | null;
  externalReference?: string | null;
  location?: TransactionLocation | null;
  time?: Date;
  transactionType?: TRANSACTION_TYPES;
  paymentType?: PAYMENT_TYPES;
  accountId?: string;
  /** `null` clears it, on a two-leg transfer only. */
  categoryId?: string | null;
  transferNature?: TRANSACTION_TRANSFER_NATURE;
  /** `amount` undefined keeps the share of an existing link, null links the whole refund. */
  refundedByTxIds?: { txId: string; amount?: Money | null }[] | null;
  refundsTargets?: { txId: string; splitId?: string | null; amount?: Money | null }[] | null;
  splits?: SplitInput[] | null; // null to clear all splits
  tagIds?: string[] | null; // null to clear all tags
  payeeId?: string | null;
  payeeLocked?: boolean;
  isPlanned?: boolean;
  excludeFromStats?: boolean;
  linkedAssetId?: string | null;
  /** Needs a link; a changed `linkedAssetId` resets it to false. */
  excludeFromAssetTotals?: boolean;
  /** Loan payment in the loan currency only: a cross-currency pair keeps true. */
  countPrincipalAsSpending?: boolean;
  /**
   * Loan payment in the loan currency only; a value is refused on any other transaction and with
   * `destinationTransactionId`. Omitted keeps the stored interest, `null` clears it. Moving the
   * payment to a loan in another currency clears it.
   */
  loanInterest?: Money | null;
  /** `null` clears the stored metadata; both fields move together. */
  originalAmount?: Money | null;
  originalCurrencyCode?: string | null;
  /** Full replacement of the payment's other accounts; `null` drops them, absent keeps them. */
  paymentLegs?: PaymentLegParam[] | null;
}

interface UpdateTransferParams {
  destinationAmount?: Money;
  destinationTransactionId?: string;
  destinationAccountId?: string;
  transferNature?: TRANSACTION_TRANSFER_NATURE;
  transferId?: string;
  /** The other side's own details; when sent, none of the main side's are copied onto it. */
  oppositeLeg?: OppositeLegDetails;
  /**
   * Skip the per-leg loan overpay guard in `createOppositeTransaction`. Set
   * only by `linkLoanPayments`, which row-locks the loan and runs one aggregate
   * overpay check for the batch. No Zod schema accepts it, so an HTTP client
   * cannot set it.
   */
  skipLoanOverpayAssert?: boolean;
}

export type UpdateTransactionParams = UpdateParams & UpdateTransferParams;
