import { ACCOUNT_TYPES } from '@bt/shared/types';
import type { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import type Accounts from '@models/accounts.model';
import { startOfDayUtc } from '@services/investments/securities-price/pricing-anchor';

export const SEAM_ACCOUNT_ATTRIBUTES = [
  'type',
  'externalData',
  'seamBalance',
] as const satisfies readonly (keyof Accounts)[];

export type SeamAccount = Pick<Accounts, (typeof SEAM_ACCOUNT_ATTRIBUTES)[number]>;

/** `bankConnection.linkedAt`; null when missing or unreadable, as on an account created from the provider. */
export const getLinkedAt = ({ externalData }: Pick<SeamAccount, 'externalData'>): Date | null => {
  const linkedAt = new Date(externalData?.bankConnection?.linkedAt ?? Number.NaN);
  return Number.isNaN(linkedAt.getTime()) ? null : linkedAt;
};

/** UTC midnight of the day the account was linked to a bank feed. */
export const getLinkDayStart = ({ externalData }: Pick<SeamAccount, 'externalData'>): Date | null => {
  const linkedAt = getLinkedAt({ externalData });
  return linkedAt && startOfDayUtc(linkedAt);
};

/** `getLinkDayStart`, or the day the account was created from its provider. Null when neither is stored. */
export const getConnectedDayStart = ({ externalData }: Pick<SeamAccount, 'externalData'>): Date | null => {
  const connectedAt = externalData?.balanceHistory?.connectedAt;
  return getLinkDayStart({ externalData }) ?? (connectedAt ? startOfDayUtc(new Date(connectedAt)) : null);
};

/** UTC midnight of the day a bank-created account's own balance history starts. */
const getBalanceHistoryStart = ({ externalData }: Pick<SeamAccount, 'externalData'>): Date | null => {
  const startsOn = externalData?.balanceHistory?.startsOn;
  return startsOn ? new Date(`${startsOn}T00:00:00.000Z`) : null;
};

/**
 * Days before `seamStart` are derived backwards from the seam balance; the bank owns the rest.
 * Null until the seam balance is stored.
 */
export const getSeam = ({ account }: { account: SeamAccount }): { seamStart: Date; seamBalance: Money } | null => {
  if (account.type === ACCOUNT_TYPES.system || account.seamBalance == null) return null;
  const seamStart =
    getLinkDayStart({ externalData: account.externalData }) ??
    getBalanceHistoryStart({ externalData: account.externalData });
  return seamStart ? { seamStart, seamBalance: account.seamBalance } : null;
};

export type BalanceHistoryRebuildBlocker =
  | 'not-bank-account'
  | 'has-seam'
  | 'linked-by-user'
  | 'awaiting-first-sync'
  | 'reconnected';

/**
 * Why `POST /accounts/:id/rebuild-balance-history` refuses the account, or null when it accepts it.
 * A reconnected account's Balances rows and opening balance come from its manual period, so the
 * earliest Balances row no longer marks the connect moment.
 */
export const getBalanceHistoryRebuildBlocker = ({
  account,
}: {
  account: SeamAccount & Pick<Accounts, 'bankDataProviderConnectionId'>;
}): BalanceHistoryRebuildBlocker | null => {
  const { externalData } = account;
  if (account.type === ACCOUNT_TYPES.system || !account.bankDataProviderConnectionId) return 'not-bank-account';
  if (getSeam({ account })) return 'has-seam';
  if (externalData?.bankConnection) return 'linked-by-user';
  if (externalData?.balanceHistory) return 'awaiting-first-sync';
  if (externalData?.connectionHistory) return 'reconnected';
  return null;
};

export const getSeamStart = ({ account }: { account: SeamAccount }): Date | null =>
  getSeam({ account })?.seamStart ?? null;

export const isBeforeSeamStart = ({ seamStart, time }: { seamStart: Date; time: Date | string }): boolean =>
  new Date(time) < seamStart;

export const isBeforeSeam = ({ account, time }: { account: SeamAccount; time: Date | string }): boolean => {
  const seamStart = getSeamStart({ account });
  return !!seamStart && isBeforeSeamStart({ seamStart, time });
};

export type RowRuleRow = {
  accountType: ACCOUNT_TYPES;
  isPlanned?: boolean | null;
  time: Date | string;
  externalData?: { balanceAdjustment?: boolean } | null;
};

/**
 * A planned or `system` row is the user's; a real row of a provider type is the bank's. On a bank
 * account a balance adjustment counts as the bank's unless it is dated before the seam.
 */
export const isUserRow = ({ account, transaction }: { account: SeamAccount; transaction: RowRuleRow }): boolean => {
  if (transaction.isPlanned) return true;
  if (transaction.accountType !== ACCOUNT_TYPES.system) return false;
  return (
    account.type === ACCOUNT_TYPES.system ||
    transaction.externalData?.balanceAdjustment !== true ||
    isBeforeSeam({ account, time: transaction.time })
  );
};

export const isUserRowOnAccount = ({
  account,
  transaction,
}: {
  account: SeamAccount;
  transaction: RowRuleRow;
}): boolean => account.type === ACCOUNT_TYPES.system || isUserRow({ account, transaction });

export const assertRowDeletableOnAccount = (params: Parameters<typeof isUserRowOnAccount>[0]): void => {
  if (!isUserRowOnAccount(params)) {
    throw new ValidationError({ message: t({ key: 'transactions.cannotDeleteExternal' }) });
  }
};
