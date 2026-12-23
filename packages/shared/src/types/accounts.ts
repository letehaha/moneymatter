import type { CurrencyMeta } from './currencies';
import type { EntityLogoFields, EntityLogoWritePayload } from './entity-logo';
import type { Decimal } from './money';
import type { RecordId } from './record-id';
import type { ResourceShareInfo } from './sharing';
import type { NetWorthAssetKind, NetWorthLiabilityKind } from './stats/net-worth';
import type { PAYMENT_TYPES, TRANSACTION_TYPES } from './transactions';

export enum ACCOUNT_TYPES {
  system = 'system',
  monobank = 'monobank', // monobank provider connection
  enableBanking = 'enable-banking', // enable-banking provider connection
  lunchflow = 'lunchflow', // lunchflow provider connection
  walutomat = 'walutomat', // walutomat provider connection
  simplefin = 'simplefin', // SimpleFIN Bridge provider connection
  akahu = 'akahu', // Akahu (NZ open banking) provider connection
  plaid = 'plaid',
  synci = 'synci',
}

/**
 * How a credit account's stored balance relates to its credit limit.
 * `limit-inclusive`: the balance is available credit (limit included).
 * `debt`: the raw ledger balance, negative when owed; the limit is never netted off it.
 * `user-setting`: manual accounts, read per the `includeCreditLimitInStats` setting.
 */
export type CreditBalanceStyle = 'limit-inclusive' | 'debt' | 'user-setting';

export const CREDIT_BALANCE_STYLE: Record<ACCOUNT_TYPES, CreditBalanceStyle> = {
  [ACCOUNT_TYPES.system]: 'user-setting',
  [ACCOUNT_TYPES.monobank]: 'limit-inclusive',
  [ACCOUNT_TYPES.plaid]: 'limit-inclusive',
  [ACCOUNT_TYPES.enableBanking]: 'debt',
  [ACCOUNT_TYPES.lunchflow]: 'debt',
  [ACCOUNT_TYPES.walutomat]: 'debt',
  [ACCOUNT_TYPES.simplefin]: 'debt',
  [ACCOUNT_TYPES.akahu]: 'debt',
  [ACCOUNT_TYPES.synci]: 'debt',
};

export const isDebtStyleAccount = ({ accountType }: { accountType: ACCOUNT_TYPES }): boolean =>
  CREDIT_BALANCE_STYLE[accountType] === 'debt';

/**
 * Supported bank data provider types
 */
export enum BANK_PROVIDER_TYPE {
  MONOBANK = 'monobank',
  ENABLE_BANKING = 'enable-banking',
  LUNCHFLOW = 'lunchflow',
  WALUTOMAT = 'walutomat',
  SIMPLEFIN = 'simplefin',
  AKAHU = 'akahu',
  PLAID = 'plaid',
  SYNCI = 'synci',
}

/** Provider names in PostHog events. The app and the backend must send the same ones, or funnels split. */
export const BANK_PROVIDER_ANALYTICS_NAME = {
  [BANK_PROVIDER_TYPE.MONOBANK]: 'monobank',
  [BANK_PROVIDER_TYPE.ENABLE_BANKING]: 'enable_banking',
  [BANK_PROVIDER_TYPE.LUNCHFLOW]: 'lunchflow',
  [BANK_PROVIDER_TYPE.WALUTOMAT]: 'walutomat',
  [BANK_PROVIDER_TYPE.SIMPLEFIN]: 'simplefin',
  [BANK_PROVIDER_TYPE.AKAHU]: 'akahu',
  [BANK_PROVIDER_TYPE.PLAID]: 'plaid',
  [BANK_PROVIDER_TYPE.SYNCI]: 'synci',
} as const satisfies Record<BANK_PROVIDER_TYPE, string>;
/** `synci_managed` is a bank connected through MoneyMatter's own Synci app. */
export type BankAnalyticsProvider = (typeof BANK_PROVIDER_ANALYTICS_NAME)[BANK_PROVIDER_TYPE] | 'synci_managed';

/** Monobank launched in November 2017; nothing older exists to load. A string, so no caller can mutate a shared Date. */
export const MONOBANK_HISTORY_START = '2017-11-01T00:00:00Z';
/** Monobank's statement API returns at most 31 days per request, one request per minute. */
export const MONOBANK_MAX_DAYS_PER_REQUEST = 31;
/** A full-history load stops after this many empty requests (~months) in a row: the account's history has ended. */
export const MONOBANK_HISTORY_END_EMPTY_REQUESTS = 6;

export const PROVIDER_TO_ACCOUNT_TYPE: Record<BANK_PROVIDER_TYPE, ACCOUNT_TYPES> = {
  [BANK_PROVIDER_TYPE.MONOBANK]: ACCOUNT_TYPES.monobank,
  [BANK_PROVIDER_TYPE.ENABLE_BANKING]: ACCOUNT_TYPES.enableBanking,
  [BANK_PROVIDER_TYPE.LUNCHFLOW]: ACCOUNT_TYPES.lunchflow,
  [BANK_PROVIDER_TYPE.WALUTOMAT]: ACCOUNT_TYPES.walutomat,
  [BANK_PROVIDER_TYPE.SIMPLEFIN]: ACCOUNT_TYPES.simplefin,
  [BANK_PROVIDER_TYPE.AKAHU]: ACCOUNT_TYPES.akahu,
  [BANK_PROVIDER_TYPE.PLAID]: ACCOUNT_TYPES.plaid,
  [BANK_PROVIDER_TYPE.SYNCI]: ACCOUNT_TYPES.synci,
};

export interface PlaidLinkTokenResponse {
  linkToken: string;
}

/**
 * Why a bank-data-provider connection was deactivated. Stored on
 * `BankDataProviderConnections.metadata.deactivationReason`. Drives the
 * "needs reauth" UI surfacing – only `AUTH_FAILURE` deactivations are
 * shown to the user, manual disconnects stay hidden.
 *
 * `RESTORED` marks a connection that came in through a data-backup restore:
 * its encrypted credentials were undecryptable on this instance and were
 * replaced with an empty stub, so the connection is honestly broken and the
 * user must reconnect before it can sync again.
 *
 * `PLAN_ENDED` marks a managed bank connection whose plan or trial ended: it stops
 * syncing and is removed after a grace period unless the user gets access back.
 */
export const DEACTIVATION_REASON = {
  AUTH_FAILURE: 'auth_failure',
  RESTORED: 'restored',
  PLAN_ENDED: 'plan_ended',
} as const;

export type DeactivationReason = (typeof DEACTIVATION_REASON)[keyof typeof DEACTIVATION_REASON];

export enum ACCOUNT_STATUSES {
  active = 'active',
  archived = 'archived',
}

export enum ACCOUNT_CATEGORIES {
  general = 'general',
  cash = 'cash',
  currentAccount = 'current-account',
  creditCard = 'credit-card',
  saving = 'saving',
  bonus = 'bonus',
  insurance = 'insurance',
  investment = 'investment',
  loan = 'loan',
  overdraft = 'overdraft',
  crypto = 'crypto',
  vehicle = 'vehicle',
  asset = 'asset',
}

export interface AccountCategoryMeta {
  /**
   * The category owns a required 1:1 sidecar row (LoanDetails, Vehicles), a
   * dedicated creation endpoint, and a balance computed by that flow (loan
   * projection, depreciation curve) instead of `initialBalance + Σtransactions`.
   */
  managedBalance: boolean;
  /** The balance is set by dated valuations; the adjustment rows between them are derived from those values. */
  valueTracked: boolean;
  /** The balance should never drop below zero, so a forecast crossing below it warns the user. */
  lowBalanceWarning: boolean;
  /**
   * Where the account's balance lands in net worth.
   * - `signSplit`: a positive balance is the `positive` asset kind, a negative one
   *   the `negative` liability kind (`null` keeps it inside the asset kind).
   *   Only the ones whose `positive` kind is `cash` are netted against a credit limit.
   * - `liability`: the whole signed balance is that liability kind.
   * - `external`: valued by its own calculator, never read from Balances.
   */
  netWorth:
    | {
        mode: 'signSplit';
        /** Only the kinds the Balances series readers partition by. */
        positive: Extract<NetWorthAssetKind, 'cash' | 'realAssets'>;
        negative: NetWorthLiabilityKind | null;
      }
    | { mode: 'liability'; kind: NetWorthLiabilityKind }
    | { mode: 'external' };
}

const DEPOSIT_ACCOUNT_META = {
  managedBalance: false,
  valueTracked: false,
  lowBalanceWarning: false,
  netWorth: { mode: 'signSplit', positive: 'cash', negative: ACCOUNT_CATEGORIES.overdraft },
} as const satisfies AccountCategoryMeta;

const SPENDING_ACCOUNT_META = {
  ...DEPOSIT_ACCOUNT_META,
  lowBalanceWarning: true,
} as const satisfies AccountCategoryMeta;

/** How each account category behaves. Every category-wide rule reads this instead of naming categories. */
export const ACCOUNT_CATEGORY_META = {
  [ACCOUNT_CATEGORIES.general]: SPENDING_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.cash]: SPENDING_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.currentAccount]: SPENDING_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.saving]: SPENDING_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.bonus]: DEPOSIT_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.insurance]: DEPOSIT_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.investment]: DEPOSIT_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.crypto]: DEPOSIT_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.overdraft]: DEPOSIT_ACCOUNT_META,
  [ACCOUNT_CATEGORIES.creditCard]: {
    managedBalance: false,
    valueTracked: false,
    lowBalanceWarning: false,
    netWorth: { mode: 'signSplit', positive: 'cash', negative: ACCOUNT_CATEGORIES.creditCard },
  },
  [ACCOUNT_CATEGORIES.loan]: {
    managedBalance: true,
    valueTracked: false,
    lowBalanceWarning: false,
    netWorth: { mode: 'liability', kind: ACCOUNT_CATEGORIES.loan },
  },
  [ACCOUNT_CATEGORIES.vehicle]: {
    managedBalance: true,
    valueTracked: false,
    lowBalanceWarning: false,
    netWorth: { mode: 'external' },
  },
  [ACCOUNT_CATEGORIES.asset]: {
    managedBalance: false,
    valueTracked: true,
    lowBalanceWarning: false,
    netWorth: { mode: 'signSplit', positive: 'realAssets', negative: null },
  },
} as const satisfies Record<ACCOUNT_CATEGORIES, AccountCategoryMeta>;

/** `accountCategory` is a free VARCHAR, so a missing or unknown value reads as `general`. */
export const getAccountCategoryMeta = ({ category }: { category?: string | null }): AccountCategoryMeta =>
  category && Object.prototype.hasOwnProperty.call(ACCOUNT_CATEGORY_META, category)
    ? ACCOUNT_CATEGORY_META[category as ACCOUNT_CATEGORIES]
    : ACCOUNT_CATEGORY_META[ACCOUNT_CATEGORIES.general];

type DedicatedFlowAccountCategory = {
  [K in ACCOUNT_CATEGORIES]: (typeof ACCOUNT_CATEGORY_META)[K]['managedBalance'] extends true ? K : never;
}[ACCOUNT_CATEGORIES];

export const isDedicatedFlowAccountCategory = (
  category: ACCOUNT_CATEGORIES,
): category is DedicatedFlowAccountCategory => getAccountCategoryMeta({ category }).managedBalance;

/**
 * The `managedBalance` categories. They must never be created through the
 * generic `POST /accounts` path — that would produce a sidecar-less account —
 * so the create service rejects them. The create-account UI opens the vehicle
 * form for a vehicle and leaves loans to the Loans page. The balance-revalue
 * paths skip them too.
 */
export const DEDICATED_FLOW_ACCOUNT_CATEGORIES: readonly DedicatedFlowAccountCategory[] =
  Object.values(ACCOUNT_CATEGORIES).filter(isDedicatedFlowAccountCategory);

/** A deposit-like account: its positive balance counts as cash in net worth. */
export const isCashCategory = ({ category }: { category?: string | null }): boolean => {
  const { netWorth } = getAccountCategoryMeta({ category });
  return netWorth.mode === 'signSplit' && netWorth.positive === 'cash';
};

export const isLowBalanceAccountCategory = ({ category }: { category?: string | null }): boolean =>
  getAccountCategoryMeta({ category }).lowBalanceWarning;

/** An account whose positive balance counts as a real asset (`assets.realAssets`) in net worth. */
export const isRealAssetCategory = ({ category }: { category?: string | null }): boolean => {
  const { netWorth } = getAccountCategoryMeta({ category });
  return netWorth.mode === 'signSplit' && netWorth.positive === 'realAssets';
};

/** An account whose value is set by hand instead of derived from transactions. */
export const isValueTrackedCategory = ({ category }: { category?: string | null }): boolean =>
  getAccountCategoryMeta({ category }).valueTracked;

export type LoanCollateralKind = Extract<NetWorthAssetKind, 'realAssets' | 'vehicles'>;

/** The net-worth kind a loan secured by an account of this category belongs to; `null` when it can't secure a loan. */
export const getLoanCollateralKind = ({ category }: { category?: string | null }): LoanCollateralKind | null => {
  if (category === ACCOUNT_CATEGORIES.vehicle) return 'vehicles';
  return isRealAssetCategory({ category }) ? 'realAssets' : null;
};

const categoriesWithNetWorthMode = ({ mode }: { mode: AccountCategoryMeta['netWorth']['mode'] }) =>
  Object.values(ACCOUNT_CATEGORIES).filter((category) => ACCOUNT_CATEGORY_META[category].netWorth.mode === mode);

/** Categories per net-worth mode, for the SQL filters that partition balance reads. */
export const ACCOUNT_CATEGORIES_BY_NET_WORTH_MODE: {
  readonly liability: readonly ACCOUNT_CATEGORIES[];
  readonly external: readonly ACCOUNT_CATEGORIES[];
} = {
  liability: categoriesWithNetWorthMode({ mode: 'liability' }),
  external: categoriesWithNetWorthMode({ mode: 'external' }),
};

/**
 * Categories kept out of the cash balance reads and credit-limit netting: each has its own
 * partition, calculator or series. An exclude list, so an unknown category still reads as cash.
 */
export const NON_CASH_ACCOUNT_CATEGORIES: readonly ACCOUNT_CATEGORIES[] = Object.values(ACCOUNT_CATEGORIES).filter(
  (category) => !isCashCategory({ category }),
);

/**
 * The net-worth slot one account balance lands in at a snapshot, or `null` when
 * the category is valued outside Balances. A zero balance is an asset.
 */
export const classifyNetWorthBalance = ({
  category,
  amount,
}: {
  category?: string | null;
  amount: number;
}): { side: 'assets'; kind: NetWorthAssetKind } | { side: 'liabilities'; kind: NetWorthLiabilityKind } | null => {
  const { netWorth } = getAccountCategoryMeta({ category });
  if (netWorth.mode === 'external') return null;
  if (netWorth.mode === 'liability') return { side: 'liabilities', kind: netWorth.kind };
  return amount < 0 && netWorth.negative
    ? { side: 'liabilities', kind: netWorth.negative }
    : { side: 'assets', kind: netWorth.positive };
};

/** Where linking puts the balance residual the post-link sync leaves unexplained. */
export const LINK_RESIDUAL_TARGETS = ['opening-balance', 'adjustment'] as const;
export type LinkResidualTarget = (typeof LINK_RESIDUAL_TARGETS)[number];

/** `GET /accounts/:id/unlink-preview`: what an unlink corrects, and the manual rows the bank never counted. */
export interface UnlinkPreview {
  difference: number;
  manualTransactionsCount: number;
  /** Newest first, at most 200 of the `manualTransactionsCount` rows. */
  manualTransactions: {
    id: RecordId;
    time: string;
    note: string | null;
    amount: number;
    transactionType: TRANSACTION_TYPES;
  }[];
  /** The target the unlink uses when none is sent. */
  defaultResidualTarget: LinkResidualTarget;
}

/**
 * Known structure for account externalData field.
 * This is a JSONB field that can contain additional custom data.
 */
export interface AccountExternalData {
  /** Bank connection linking metadata (for linked system accounts) */
  bankConnection?: {
    linkedAt: string; // ISO date string
    balanceReconciliation: {
      systemBalance: Decimal;
      externalBalance: Decimal;
      difference: Decimal;
      adjustmentTransactionId: RecordId | null;
      /** Where the post-link residual goes. Absent means the opening-balance path. */
      residualTarget?: LinkResidualTarget;
      /** Residual the post-link sync left unexplained, folded into the opening balance. */
      absorbedResidual?: Decimal;
      /**
       * Set at link time for queue-synced providers, whose residual cannot be
       * measured until the worker persists the sync. The queue's completion
       * path runs the deferred absorb and clears this.
       */
      pendingAbsorb?: boolean;
    };
  };
  /**
   * Set on accounts created by a bank connection. Days before `startsOn` (`YYYY-MM-DD`) are derived
   * backwards from the seam balance; null until the first successful sync stamps it.
   */
  balanceHistory?: {
    startsOn: string | null;
    /** ISO moment the bank connection created the account. */
    connectedAt: string;
    /** The provider reported a balance when the account was created. */
    connectBalanceReported?: boolean;
  };
  // Allow any additional custom fields
  [key: string]: unknown;
}

export interface AccountModel extends EntityLogoFields {
  type: ACCOUNT_TYPES;
  id: RecordId;
  name: string;
  initialBalance: number;
  refInitialBalance: number;
  currentBalance: number;
  refCurrentBalance: number;
  creditLimit: number;
  refCreditLimit: number;
  accountCategory: ACCOUNT_CATEGORIES;
  defaultPaymentType: PAYMENT_TYPES | null;
  currencyCode: string;
  userId: number;
  externalId?: RecordId;
  externalUrl: string | null;
  /** Asset accounts only. With `purchaseDate`, it is the asset's value from that date when it precedes every other value. */
  purchasePrice: number | null;
  otherPurchaseCosts: number | null;
  /** yyyy-MM-dd */
  purchaseDate: string | null;
  status: ACCOUNT_STATUSES;
  excludeFromStats: boolean;
  bankDataProviderConnectionId?: RecordId;
  /**
   * Provider type denormalized from the connection so the account list / card can render
   * the bank logo without a per-account `GET /connections/:id` round-trip. Safe to expose
   * to share recipients (who can't reach the owner-scoped connection-details endpoint).
   */
  bankProviderType?: BANK_PROVIDER_TYPE | null;
  bankSeamAt: string | null;
  canRebuildBalanceHistory?: boolean;
  /** Present on user-facing list/detail responses; absent on internal serializations. */
  share?: ResourceShareInfo;
  /** Decimals, symbol and kind of the account currency as the account owner defines them. */
  currencyMeta?: CurrencyMeta;
}

/**
 * Serialized account wire shape (DB → API): every monetary field is a decimal,
 * `id`/`type`/`accountCategory` are plain
 * strings, and owner-only bank-link metadata is stripped for share recipients.
 * The single source of truth for both the backend serializer's return type and
 * the frontend loan/account response shapes, so the two can't drift.
 */
export interface AccountApiResponse extends EntityLogoFields {
  id: string;
  name: string;
  initialBalance: number;
  refInitialBalance: number;
  currentBalance: number;
  refCurrentBalance: number;
  creditLimit: number;
  refCreditLimit: number;
  type: ACCOUNT_TYPES;
  accountCategory: string;
  defaultPaymentType: PAYMENT_TYPES | null;
  currencyCode: string;
  userId: number;
  externalId: string | null;
  externalUrl: string | null;
  purchasePrice: number | null;
  otherPurchaseCosts: number | null;
  purchaseDate: string | null;
  status: ACCOUNT_STATUSES;
  excludeFromStats: boolean;
  bankDataProviderConnectionId: string | null;
  /** Provider type denormalized from the connection so the frontend can render the
   *  bank logo without a per-account connection-details lookup (which is owner-scoped
   *  and unreachable for share recipients). */
  bankProviderType: BANK_PROVIDER_TYPE | null;
  /** Start of the day the bank owns the balance from (a manual account's link day, or where a bank-created account's own history starts): manual rows before it move the derived history before it. */
  bankSeamAt: string | null;
  /** Owner-only: a bank account `POST /accounts/:id/rebuild-balance-history` would accept, a running sync aside. */
  canRebuildBalanceHistory: boolean;
  needsRelink?: boolean;
  /** Present on user-facing list/detail responses; absent on internal serializations. */
  share?: ResourceShareInfo;
  /** Decimals, symbol and kind of the account currency as the account owner defines them. */
  currencyMeta?: CurrencyMeta;
}

/** `GET /accounts/:id/linked-totals`: the asset's linked income and expenses, as decimals in its currency. */
export interface AssetLinkedTotalsResponse {
  currencyCode: string;
  moneyIn: number;
  /** Zero or negative. */
  moneyOut: number;
  net: number;
  /** Rows marked `excludeFromAssetTotals`; `amount` is signed like `net`. */
  notCounted: { count: number; amount: number };
}

/**
 * Serialized account-group wire shape (DB → API), with nested accounts already
 * serialized and child groups nested the same way. The single source of truth
 * for both the backend serializer's return type and the frontend group type, so
 * the two can't drift.
 */
export interface AccountGroupApiResponse extends EntityLogoFields {
  id: string;
  name: string;
  userId: number;
  parentGroupId: string | null;
  bankDataProviderConnectionId: string | null;
  accounts: AccountApiResponse[];
  childGroups: AccountGroupApiResponse[];
}

/**
 * Account model with computed `needsRelink` flag.
 * Used in API responses where the backend computes whether an Enable Banking
 * account needs to be re-linked due to schema migration (externalId was uid,
 * now should be identification_hash).
 */
export interface AccountWithRelinkStatus extends AccountModel {
  needsRelink: boolean;
}

export interface BalanceModel {
  id: RecordId;
  date: Date;
  amount: number;
  accountId: RecordId;
  account: Omit<AccountModel, 'systemType'>;
}

/** Index signature for bodies whose keys accept an explicit `null` (clear the
 *  stored value) alongside "absent = leave alone". Opt-in per body,
 *  so nulls stay rejected on every other endpoint body. */
type NullableBodyPayload = {
  [key: string | number]: string | number | boolean | null | undefined;
};

export interface CreateAccountBody extends NullableBodyPayload, EntityLogoWritePayload {
  accountCategory: AccountModel['accountCategory'];
  defaultPaymentType?: AccountModel['defaultPaymentType'];
  currencyCode: AccountModel['currencyCode'];
  name: AccountModel['name'];
  initialBalance: AccountModel['initialBalance'];
  /** yyyy-MM-dd the opening value of a value-tracked account is valued at; defaults to today. */
  valueAsOf?: string;
  creditLimit: AccountModel['creditLimit'];
  type?: AccountModel['type'];
  externalUrl?: string | null;
  /** Asset accounts only. */
  purchasePrice?: number | null;
  otherPurchaseCosts?: number | null;
  purchaseDate?: string | null;
}

export interface UpdateAccountBody extends NullableBodyPayload, EntityLogoWritePayload {
  accountCategory?: AccountModel['accountCategory'];
  defaultPaymentType?: AccountModel['defaultPaymentType'];
  name?: AccountModel['name'];
  currentBalance?: AccountModel['currentBalance'];
  initialBalance?: AccountModel['initialBalance'];
  creditLimit?: AccountModel['creditLimit'];
  status?: ACCOUNT_STATUSES;
  excludeFromStats?: boolean;
  externalUrl?: string | null;
  /** Asset accounts only; `null` clears. */
  purchasePrice?: number | null;
  otherPurchaseCosts?: number | null;
  purchaseDate?: string | null;
}
