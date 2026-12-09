import type { VerbosePaymentType } from '@/common/const';
import type { FormattedCategory } from '@/common/types';
import { AccountModel, CurrencyModel, PortfolioModel, RecordId, TransactionModel } from '@bt/shared/types';

export enum FORM_TYPES {
  income = 'income',
  expense = 'expense',
  transfer = 'transfer',
}

/**
 * Represents a refund relationship with optional split targeting.
 * When a transaction has splits, refunds should target specific splits.
 */
export interface RefundWithSplit {
  transaction: TransactionModel;
  /** The split ID this refund targets. Required when the original transaction has splits. */
  splitId?: string;
  /**
   * Share of the refund tx (in its currency) assigned to this original. `null` = the whole refund;
   * `undefined` on a "refunded by" link = keep the share the server already has.
   */
  amount?: number | null;
  /** `true` = share set by the user, `false` = filled by the app, unset = as saved. UI-only. */
  isAdjusted?: boolean;
}

export type RefundsAnoterTx = RefundWithSplit[] | null | undefined;
export type RefundedByAnotherTxs = RefundWithSplit[] | null | undefined;

/**
 * UI representation of a transaction split for form editing.
 * Uses FormattedCategory for UI display and optional id for existing splits.
 */
export interface FormSplit {
  /** UUID for existing splits, undefined for new ones */
  id?: string;
  category: FormattedCategory | null;
  amount: number | null;
  note?: string | null;
}

/** A non-main account of a multi-account payment; the main share lives in `account` + `amount`. */
export interface FormPaymentLeg {
  /** Set for a saved part or a linked transaction; absent for a row the payment will create. */
  transactionId?: RecordId;
  account: AccountModel | null;
  /** Saved leg's account id, kept so a leg whose account isn't loaded still counts as filled. */
  accountId?: RecordId;
  /** In the leg's own `currencyCode`. */
  amount: number | null;
  currencyCode?: string;
  /** The leg's share in the main account's currency; used only when the currencies differ. */
  paymentAmount?: number | null;
  /** An existing transaction linked in: its account and amount can't change here. */
  isLinked?: boolean;
  isPaymentAmountEdited?: boolean;
}

export interface UI_FORM_STRUCT {
  amount: number | null;
  account: AccountModel | null;
  toAccount?: AccountModel | null;
  toPortfolio?: PortfolioModel | null;
  /** The portfolio's recorded cash already includes this money, so linking must not add it again. */
  portfolioCashAlreadyReflected?: boolean;
  category: FormattedCategory | null;
  time: Date;
  paymentType: VerbosePaymentType | null;
  note?: string;
  externalUrl?: string;
  externalReference?: string;
  /** `undefined` = untouched, `null` = cleared by the user. */
  latitude?: number | null;
  longitude?: number | null;
  type: FORM_TYPES;
  targetAmount?: number | null;
  /** Loan an expense pays into; the form stays an expense and becomes a loan payment only on submit. */
  loanAccount?: AccountModel | null;
  /** Saved loan payment whose loan link the user removed: Save unlinks it, then saves a plain expense. */
  isLoanLinkRemoved?: boolean;
  /** Loan-leg amount in the loan's currency: the principal same-currency, the whole loan-side amount cross-currency. */
  loanPrincipal?: number | null;
  /** Same-currency loan payment only; undefined leaves the choice to the backend. */
  countPrincipalAsSpending?: boolean;
  /** Same-currency loan payment only; null means not split. */
  loanInterest?: number | null;
  refundedByTxs: RefundedByAnotherTxs;
  refundsTx: RefundsAnoterTx;
  /** Optional splits for distributing transaction amount across multiple categories */
  splits?: FormSplit[];
  /** Optional tag IDs to associate with the transaction */
  tagIds?: string[];
  /** Linked Payee id; null = no Payee set. Manual UI assignment also locks the row server-side. */
  payeeId?: string | null;
  /** True when the form initialized from an existing tx whose category was already user-touched. Used to gate the Payee auto-fill so we don't clobber an explicit category. */
  categoryUserTouched?: boolean;
  /** Set once the user or a prefill/template chose the payment type, so account switches stop applying the account default. */
  paymentTypeUserTouched?: boolean;
  /** Entry for money that hasn't moved yet: no balance impact until it's confirmed. */
  isPlanned?: boolean;
  /** Keeps the row out of the reports without removing it from the ledger. */
  excludeFromStats?: boolean;
  /** Asset or vehicle account this income or expense is about. Kept on a transfer form, never sent from it. */
  linkedAssetId?: RecordId | null;
  /** Decimal amount actually spent, in `originalCurrency`. Reaches the API only as a complete pair. */
  originalAmount?: number | null;
  /** Any ISO currency, not only the user's linked ones. Sent to the API as its `code`. */
  originalCurrency?: CurrencyModel | null;
  /** Set while the form is in multi-account mode; `undefined` = single account. */
  paymentLegs?: FormPaymentLeg[];
}

export type LoanPaymentValues = Pick<
  UI_FORM_STRUCT,
  'loanAccount' | 'loanPrincipal' | 'loanInterest' | 'countPrincipalAsSpending'
>;

/** Creation-mode starting values. */
export type TransactionPrefill = Pick<UI_FORM_STRUCT, 'type' | 'account' | 'amount' | 'time'> &
  Partial<
    Pick<
      UI_FORM_STRUCT,
      | 'category'
      | 'payeeId'
      | 'tagIds'
      | 'paymentType'
      | 'latitude'
      | 'longitude'
      | 'isPlanned'
      | 'excludeFromStats'
      | 'linkedAssetId'
      | 'splits'
      | 'toAccount'
      | 'targetAmount'
      | 'note'
      | 'externalReference'
      | 'externalUrl'
      | 'originalAmount'
      | 'originalCurrency'
      | 'paymentLegs'
    >
  >;
