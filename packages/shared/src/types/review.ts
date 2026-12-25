import type { PayeeModel, PayeeStats } from './payees';
import type { RecordId } from './record-id';
import type { TransactionModel } from './transactions';

export const REVIEW_ITEM_TYPE = {
  newPayee: 'new_payee',
  uncategorized: 'uncategorized',
  missingTags: 'missing_tags',
  assetPayment: 'asset_payment',
  transferMatch: 'transfer_match',
  syncedTransaction: 'synced_transaction',
} as const;

export type ReviewItemType = (typeof REVIEW_ITEM_TYPE)[keyof typeof REVIEW_ITEM_TYPE];

export const REVIEW_MAX_REQUIRED_TAGS = 20;
export const REVIEW_DISMISS_MAX_ITEMS = 2000;

/** What lands in the review queue. Unset toggles fall back to `REVIEW_SETTINGS_DEFAULTS`. */
export interface ReviewSettings {
  newPayees?: boolean;
  uncategorized?: boolean;
  /** Suggest linking synced rows to a loan, vehicle or asset. */
  assetPayments?: boolean;
  /** Confirm transfers a sync linked by itself. Off keeps transfers out of the queue altogether. */
  transfers?: boolean;
  /** Every transaction from this source waits for a manual check, even when nothing about it is missing. */
  checkBankSync?: boolean;
  checkImports?: boolean;
  checkMcp?: boolean;
  /** An expense carrying none of these tags needs a review. Empty or unset turns the check off. */
  requiredTagIds?: string[];
}

export const REVIEW_SETTINGS_DEFAULTS = {
  newPayees: true,
  uncategorized: true,
  assetPayments: true,
  transfers: true,
  checkBankSync: false,
  checkImports: false,
  checkMcp: true,
} as const satisfies Required<Omit<ReviewSettings, 'requiredTagIds'>>;

export interface ReviewListQuery {
  type?: ReviewItemType;
  limit: number;
  offset: number;
}

export const REVIEW_VERDICT = { confirm: 'confirm', reject: 'reject' } as const;

export type ReviewVerdict = (typeof REVIEW_VERDICT)[keyof typeof REVIEW_VERDICT];

/** Only what the user chose. The rest of the entry stays in the queue. */
export interface ReviewAnswers {
  /** Reject deletes the payee and stops the app from adding it again. */
  payee?: ReviewVerdict;
  /** Reject splits the transfer into two transactions. */
  transfer?: ReviewVerdict;
  /** Confirm links the transaction to the suggested account. */
  payment?: ReviewVerdict;
  /** The transaction's category, or the payee's default one, which can be set without answering `payee`. */
  categoryId?: RecordId;
  tagId?: RecordId;
}

/** In the order the questions are asked. A synced transaction has no question: it only waits to be seen. */
export const REVIEW_ANSWER_BY_ITEM_TYPE = {
  [REVIEW_ITEM_TYPE.newPayee]: 'payee',
  [REVIEW_ITEM_TYPE.transferMatch]: 'transfer',
  [REVIEW_ITEM_TYPE.assetPayment]: 'payment',
  [REVIEW_ITEM_TYPE.uncategorized]: 'categoryId',
  [REVIEW_ITEM_TYPE.missingTags]: 'tagId',
} as const satisfies Record<Exclude<ReviewItemType, typeof REVIEW_ITEM_TYPE.syncedTransaction>, keyof ReviewAnswers>;

export interface ReviewSaveBody {
  /** Every item of one entry, as the list returned it. */
  itemIds: RecordId[];
  answers: ReviewAnswers;
  /** Links the payment even when it is over what the loan still owes. */
  confirmOverpay?: boolean;
}

/** `subjectIds` are transactions and payees: everything waiting about them is dismissed. */
export type ReviewDismissBody =
  | { itemIds: RecordId[] }
  | { subjectIds: RecordId[] }
  | { all: true; type?: ReviewItemType };

export type ReviewItem =
  | {
      id: RecordId;
      type: Exclude<ReviewItemType, typeof REVIEW_ITEM_TYPE.assetPayment>;
    }
  | {
      id: RecordId;
      type: typeof REVIEW_ITEM_TYPE.assetPayment;
      /** Loan, vehicle or asset account the transaction looks like a payment for. */
      suggestedAccountId: RecordId;
    };

/** One transaction or payee with everything about it that waits for the user. */
export type ReviewEntry<TTransaction = TransactionModel> =
  | { kind: 'transaction'; transaction: TTransaction; items: ReviewItem[] }
  | { kind: 'payee'; payee: PayeeModel & { stats: PayeeStats | null }; items: ReviewItem[] };

/** `total` counts entries, so it is lower than the sum of `byType` when one transaction has several items. */
export interface ReviewSummary {
  total: number;
  byType: Record<ReviewItemType, number>;
}
