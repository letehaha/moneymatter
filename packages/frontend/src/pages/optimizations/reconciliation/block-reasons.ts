import { isOnBankAccount } from '@/common/utils/bank-row-permissions';
import {
  RECONCILIATION_MERGE_MAX,
  RECONCILIATION_MERGE_MIN,
  RECONCILIATION_REMOVE_MAX,
  ACCOUNT_TYPES,
  isLinkedTransfer,
  type AccountModel,
  type RecordId,
  type TransactionModel,
  type ReconciliationHistoryEvent,
} from '@bt/shared/types';

type ReconciliationAction = ReconciliationHistoryEvent['type'];

type ReconciliationBlockReason =
  | 'notBankConnected'
  | 'balanceAdjustment'
  | 'planned'
  | 'linkedTransfer'
  | 'refundLinked'
  | 'tooFew'
  | 'tooMany'
  | 'differentAccounts';

/** Client-side mirror of the backend's reconciliation validation, so the toolbar can explain a disabled action. */
export const getReconciliationBlockReasons = ({
  action,
  transactions,
  accountsRecord,
}: {
  action: ReconciliationAction;
  transactions: TransactionModel[];
  accountsRecord: Record<string, AccountModel | undefined>;
}): ReconciliationBlockReason[] => {
  const reasons: ReconciliationBlockReason[] = [];

  if (transactions.some((tx) => !isOnBankAccount({ transaction: tx, account: accountsRecord[tx.accountId] }))) {
    reasons.push('notBankConnected');
  }
  if (transactions.some((tx) => tx.isLockedBalanceAdjustment)) reasons.push('balanceAdjustment');
  if (transactions.some((tx) => tx.isPlanned)) reasons.push('planned');
  if (transactions.some((tx) => isLinkedTransfer({ tx }))) reasons.push('linkedTransfer');
  if (transactions.some((tx) => tx.refundLinked)) reasons.push('refundLinked');

  if (action === 'merge') {
    if (transactions.length < RECONCILIATION_MERGE_MIN) reasons.push('tooFew');
    if (transactions.length > RECONCILIATION_MERGE_MAX) reasons.push('tooMany');
    if (new Set(transactions.map((tx) => tx.accountId)).size > 1) reasons.push('differentAccounts');
  } else if (transactions.length > RECONCILIATION_REMOVE_MAX) {
    reasons.push('tooMany');
  }

  return reasons;
};

const isBankRow = ({ tx }: { tx: TransactionModel }) => tx.accountType !== ACCOUNT_TYPES.system;

/** A merge holding a bank row must keep one, or the bank's entry survives only as a row the sync doesn't know. */
export const canKeepInMerge = ({ tx, transactions }: { tx: TransactionModel; transactions: TransactionModel[] }) =>
  isBankRow({ tx }) || !transactions.some((row) => isBankRow({ tx: row }));

/**
 * Preselects only for a selection mixing bank and manual rows, where a manual row can't be kept.
 * Booked first: the server refuses a pending survivor when a booked row is merged into it.
 */
export const getDefaultMergeSurvivorId = ({
  transactions,
  preferredId,
}: {
  transactions: TransactionModel[];
  preferredId?: RecordId;
}): RecordId | null => {
  const preferred = transactions.find((tx) => tx.id === preferredId);
  if (preferred && canKeepInMerge({ tx: preferred, transactions })) return preferred.id;
  const bankRows = transactions.filter((tx) => isBankRow({ tx }));
  if (bankRows.length === 0 || bankRows.length === transactions.length) return null;
  return (bankRows.find((tx) => !tx.isPending) ?? bankRows[0])?.id ?? null;
};
