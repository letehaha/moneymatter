import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_CATEGORIES_BY_NET_WORTH_MODE,
  ACCOUNT_TYPES,
  type AccountModel,
  type TransactionModel,
  isCashCategory,
  isDedicatedFlowAccountCategory,
  isRealAssetCategory,
} from '@bt/shared/types';

import type { BalanceTypeValue } from './net-worth-composition';

type SpikeScopeAccount = Pick<
  AccountModel,
  'id' | 'accountCategory' | 'currencyCode' | 'type' | 'excludeFromStats' | 'share'
>;

/**
 * Accounts whose transactions can explain a move of the given balance line.
 * `null` is every account (the total line); an empty list is a line no account
 * transaction feeds (portfolios and ventures are valued by price).
 * A scoped line counts only owned accounts that are included in stats.
 */
export function selectSpikeAccounts({
  balanceType,
  accounts,
}: {
  balanceType: BalanceTypeValue;
  accounts: SpikeScopeAccount[];
}): SpikeScopeAccount[] | null {
  const onLine = accounts.filter((a) => !a.excludeFromStats && (!a.share || a.share.isOwner));
  switch (balanceType) {
    case 'total':
      return null;
    case 'accounts':
      return onLine.filter((a) => isCashCategory({ category: a.accountCategory }));
    case 'realAssets':
      return onLine.filter((a) => isRealAssetCategory({ category: a.accountCategory }));
    case 'vehicles':
      return onLine.filter((a) => a.accountCategory === ACCOUNT_CATEGORIES.vehicle);
    case 'loans':
      return onLine.filter((a) => ACCOUNT_CATEGORIES_BY_NET_WORTH_MODE.liability.includes(a.accountCategory));
    case 'portfolios':
    case 'ventures':
      return [];
    default:
      return balanceType satisfies never;
  }
}

/**
 * True when the scope holds an account whose base-currency balance is re-valued daily,
 * so its line moves with the exchange rate on days without transactions.
 * Bank-connected and loan/vehicle accounts are never re-valued.
 */
export function hasFxRevaluedAccount({
  accounts,
  baseCurrencyCode,
}: {
  accounts: SpikeScopeAccount[];
  baseCurrencyCode: string | undefined;
}): boolean {
  if (!baseCurrencyCode) return false;
  return accounts.some(
    (a) =>
      a.type === ACCOUNT_TYPES.system &&
      !isDedicatedFlowAccountCategory(a.accountCategory) &&
      a.currencyCode !== baseCurrencyCode,
  );
}

/**
 * True when exchange rates are the only cause left for the move: the scope holds a
 * re-valued account and no in-scope transaction moved money that day.
 * `transactions` is undefined until the day's list has loaded, which reads as false.
 */
export function isExchangeRateDriven({
  accounts,
  baseCurrencyCode,
  transactions,
}: {
  accounts: SpikeScopeAccount[];
  baseCurrencyCode: string | undefined;
  transactions: Pick<TransactionModel, 'refAmount'>[] | undefined;
}): boolean {
  if (!transactions) return false;
  return hasFxRevaluedAccount({ accounts, baseCurrencyCode }) && transactions.every((tx) => tx.refAmount === 0);
}
