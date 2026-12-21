import type { RecordId } from './record-id';

/**
 * How far ahead `GET /accounts/low-balance-forecast` looks. Plans and recurring payments rarely
 * cover all income, so a longer forecast drifts below zero for most users.
 */
export const LOW_BALANCE_FORECAST_HORIZON_DAYS = 14;

/** Longest range `GET /calendar/balance-forecast` accepts. */
export const MAX_BALANCE_FORECAST_RANGE_DAYS = 366;

/** How many years past today `GET /calendar/balance-forecast` accepts as `to`. */
export const MAX_BALANCE_FORECAST_YEARS_AHEAD = 5;

export interface BalanceForecastDay {
  /** `yyyy-MM-dd` in the user's timezone. */
  date: string;
  /** End-of-day balance, decimal. */
  balance: number;
}

/** `GET /calendar/balance-forecast`: the account's own currency for one account, the base currency for several. */
export interface BalanceForecastResponse {
  currencyCode: string;
  days: BalanceForecastDay[];
  /** Accounts left out of a multi-account total because no exchange rate converts them. */
  excludedAccountIds: RecordId[];
}

export type ForecastItemSource =
  | { kind: 'planned'; transactionId: RecordId }
  | { kind: 'recurring'; subscriptionId: RecordId };

/** One entry of `GET /accounts/low-balance-forecast`: the first day the account's balance goes below zero. */
export interface LowBalanceForecastEntry {
  accountId: RecordId;
  /** `yyyy-MM-dd` in the user's timezone. */
  date: string;
  /** End-of-day balance on `date`, decimal, in `currencyCode`. */
  balance: number;
  currencyCode: string;
  causedBy: ForecastItemSource & {
    /** The plan's note or category, the subscription's name; null when a plan has neither. */
    name: string | null;
    /** Signed decimal in the account's currency: negative for an expense. */
    amount: number;
  };
}
