import { RecordId } from '../record-id';
import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from './transactions';
import type { TransactionModel } from './transactions';

/**
 * `common_transfer` and `transfer_to_loan` share every two-leg invariant
 * (linked `transferId`, opposite-direction legs, balance debit/credit), so all
 * branches driving creation/update/deletion/UI must treat them identically.
 * The label differs only so loan views can isolate payments without joining
 * through the destination account's category.
 */
export const isTwoLegTransfer = (nature: TRANSACTION_TRANSFER_NATURE | undefined | null): boolean =>
  nature === TRANSACTION_TRANSFER_NATURE.common_transfer || nature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan;

/**
 * Money that stays inside the user's tracked world, so it is neither income nor
 * expense. `transfer_out_wallet` is absent on purpose: that money leaves the
 * tracked accounts.
 */
export const isInternalTransfer = (nature: TRANSACTION_TRANSFER_NATURE | undefined | null): boolean =>
  isTwoLegTransfer(nature) ||
  nature === TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio ||
  nature === TRANSACTION_TRANSFER_NATURE.transfer_to_venture;

/**
 * One row per transfer: the income leg of a two-leg transfer is dropped when its
 * expense leg is in the same set, and kept when it is the only leg present
 * (e.g. a view scoped to the destination account).
 */
export const dedupeTransferLegs = <
  T extends {
    transferNature: TRANSACTION_TRANSFER_NATURE;
    transactionType: TRANSACTION_TYPES;
    transferId?: string | null;
  },
>(
  rows: T[],
): T[] => {
  const transferIdsWithExpense = new Set(
    rows
      .filter((row) => isTwoLegTransfer(row.transferNature) && row.transactionType === TRANSACTION_TYPES.expense)
      .map((row) => row.transferId),
  );

  return rows.filter(
    (row) =>
      !isTwoLegTransfer(row.transferNature) ||
      row.transactionType === TRANSACTION_TYPES.expense ||
      !transferIdsWithExpense.has(row.transferId),
  );
};

/**
 * Splits amounts on `transactionType`, never on the sign: amounts are stored positive.
 * Internal transfers stay out of income, expense and net, since only one leg of a pair
 * is ever counted and either side would book a full-value amount that never happened.
 * Unit-agnostic: the result is in whatever unit `refAmount` carries.
 */
export const sumTransactionTotals = (
  rows: { transferNature: TRANSACTION_TRANSFER_NATURE; transactionType: TRANSACTION_TYPES; refAmount: number }[],
) => {
  let income = 0;
  let expense = 0;
  let transfers = 0;

  for (const row of rows) {
    if (isInternalTransfer(row.transferNature)) transfers += row.refAmount;
    else if (row.transactionType === TRANSACTION_TYPES.income) income += row.refAmount;
    else expense += row.refAmount;
  }

  return { income, expense, net: income - expense, transfers };
};

const IS_LINKED_NATURE = {
  [TRANSACTION_TRANSFER_NATURE.not_transfer]: false,
  [TRANSACTION_TRANSFER_NATURE.common_transfer]: true,
  [TRANSACTION_TRANSFER_NATURE.transfer_out_wallet]: false,
  [TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio]: true,
  [TRANSACTION_TRANSFER_NATURE.transfer_to_venture]: true,
  [TRANSACTION_TRANSFER_NATURE.transfer_to_loan]: true,
} satisfies Record<TRANSACTION_TRANSFER_NATURE, boolean>;

/** Natures of a transaction already linked as a transfer; `transfer_out_wallet` can still be re-linked. */
export const LINKED_TRANSFER_NATURES: readonly TRANSACTION_TRANSFER_NATURE[] = (
  Object.keys(IS_LINKED_NATURE) as TRANSACTION_TRANSFER_NATURE[]
).filter((nature) => IS_LINKED_NATURE[nature]);

export const isLinkedTransfer = ({
  tx,
}: {
  tx: { transferId: string | null; transferNature: TRANSACTION_TRANSFER_NATURE };
}) => tx.transferId != null || LINKED_TRANSFER_NATURES.includes(tx.transferNature);

export interface UnlinkTransferTransactionsBody {
  transferIds: string[];
}
// Array of income/expense pairs to link between each other. It's better to pass
// exactly exactly as described in the type, but in fact doesn't really matter
export interface LinkTransactionsBody {
  ids: [baseTxId: RecordId, destinationTxId: RecordId][];
}

export type GetTransferRecommendationsResponse = TransactionModel[];

// Bulk Transfer Scan
export interface BulkTransferScanBody {
  from: string;
  to: string;
  limit?: number;
  offset?: number;
  includeOutOfWallet?: boolean;
  /** Has the AI drop unrelated pairs. The response then holds every match at once, unpaginated. */
  aiReview?: boolean;
  /** Leaves out matches scoring below this; an expense left with none drops out. Default 50. */
  minConfidence?: number;
}

/** Score floors of the scan's quick filters. `all` is the lowest score a scan ever offers. */
export const TRANSFER_SCORE_FILTERS = { all: 50, high: 75, exact: 100 } as const;
export type TransferScoreFilter = keyof typeof TRANSFER_SCORE_FILTERS;

export interface TransferSuggestionPair {
  expenseId: RecordId;
  incomeId: RecordId;
}

export const TRANSFER_AI_VERDICTS = ['likely', 'possible', 'unlikely'] as const;
export type TransferAiVerdict = (typeof TRANSFER_AI_VERDICTS)[number];

export interface BulkTransferScanMatch {
  transaction: TransactionModel;
  confidence: number;
  /** Set on an AI-reviewed scan; `unlikely` pairs are left out of the response. */
  ai?: { verdict: Exclude<TransferAiVerdict, 'unlikely'>; reason: string };
}

export interface BulkTransferScanItem {
  expense: TransactionModel;
  matches: BulkTransferScanMatch[];
}

export interface BulkTransferScanResponse {
  total: number;
  items: BulkTransferScanItem[];
  /** Expenses with at least one match at each filter's floor, whatever `minConfidence` was asked. */
  counts: Record<TransferScoreFilter, number>;
  /** 100% pairs that can be linked together: the expense has one such match and the income no other. */
  exactPairs: TransferSuggestionPair[];
}

// Transfer Suggestion Dismissals
export interface DismissTransferSuggestionBody {
  expenseTransactionId: RecordId;
  incomeTransactionId: RecordId;
}

export type RestoreTransferSuggestionBody = DismissTransferSuggestionBody;

export interface ListTransferSuggestionDismissalsQuery {
  limit?: number;
  offset?: number;
}

export interface TransferSuggestionDismissal {
  expense: TransactionModel;
  income: TransactionModel;
  confidence: number;
  dismissedAt: string;
}

export interface ListTransferSuggestionDismissalsResponse {
  total: number;
  items: TransferSuggestionDismissal[];
}
