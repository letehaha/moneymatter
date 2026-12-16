import { ACCOUNT_TYPES, type AccountModel, type TransactionModel } from '@bt/shared/types';
import { format, startOfDay } from 'date-fns';

type BankRow = Pick<TransactionModel, 'accountType'> &
  Partial<Pick<TransactionModel, 'isPlanned' | 'isLockedBalanceAdjustment'>>;
type BankRowAccount = Pick<AccountModel, 'type'>;
type BankRowPermissions = { canEditLockedFields: boolean; canDelete: boolean };

const OPEN: BankRowPermissions = { canEditLockedFields: true, canDelete: true };
const LOCKED: BankRowPermissions = { canEditLockedFields: false, canDelete: false };

export const isBankAccount = ({ account }: { account: Partial<Pick<AccountModel, 'type'>> }): boolean =>
  !!account.type && account.type !== ACCOUNT_TYPES.system;

/** An unknown account (a shared tracker's row) counts as manual only when the row says `system`. */
export const isOnBankAccount = ({
  transaction,
  account,
}: {
  transaction: Pick<TransactionModel, 'accountType'>;
  account: Pick<AccountModel, 'type'> | undefined;
}): boolean => (account ? isBankAccount({ account }) : transaction.accountType !== ACCOUNT_TYPES.system);

/** Amount, date, type and delete locks: a row the bank synced onto a bank account, or an adjustment the server locks. */
export const getBankRowPermissions = ({
  transaction,
  account,
}: {
  transaction: BankRow;
  account: BankRowAccount | undefined;
}): BankRowPermissions => {
  if (transaction.isLockedBalanceAdjustment) return LOCKED;
  if (transaction.isPlanned || transaction.accountType === ACCOUNT_TYPES.system) return OPEN;
  return isOnBankAccount({ transaction, account }) ? LOCKED : OPEN;
};

/** A leg whose amount, date and type the bank owns. */
export const isBankLockedLeg = ({
  transaction,
  account,
}: {
  transaction: BankRow | undefined;
  account: BankRowAccount | undefined;
}): boolean => !!transaction && !getBankRowPermissions({ transaction, account }).canEditLockedFields;

/** The seam in the viewer's local time: the day, plus the time when the seam isn't at local midnight. */
export const formatBankSeamDay = ({ seamAt }: { seamAt: Date | string }): string => {
  const date = new Date(seamAt);
  return format(date, startOfDay(date).getTime() === date.getTime() ? 'dd MMM yyyy' : 'dd MMM yyyy, HH:mm');
};
