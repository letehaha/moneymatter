import { api } from '@/api/_api';
import type { SupportedLocale } from '@bt/shared/i18n/locales';
import type {
  CategoryMappingPreset,
  CategoryOrder,
  ColorThemeSettings,
  DashboardDensity,
  FireSettings,
  FireSettingsSnapshot,
  PAYMENT_TYPES,
  TransactionOptionalField,
  SidebarSectionsConfig,
  CalendarLayersConfig,
  SavedPivotView,
  SavedTransactionView,
  CurrencyDisplayPreference,
  NotificationPreferences,
  UnrealizedLossAlertsSettings,
  ChatRetentionDays,
} from '@bt/shared/types';

export interface DashboardWidgetConfig {
  /** The widget type, a `WIDGET_REGISTRY` key. */
  widgetId: string;
  /** This widget on the dashboard; a type can appear more than once. */
  id: string;
  colSpan?: number;
  rowSpan?: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  config?: Record<string, unknown>;
}

export type PlacedDashboardWidget = DashboardWidgetConfig & { x: number; y: number; w: number; h: number };

/** Widgets saved before widget ids existed, or by shipped iOS builds, have no `id`. */
export type StoredDashboardWidget = Omit<DashboardWidgetConfig, 'id'> & { id?: string };

export type { DashboardDensity };

/** Optional links under the sidebar's Accounts nav group. Each is visible when unset. */
export interface SidebarNavConfig {
  loans?: boolean;
  investments?: boolean;
  venture?: boolean;
}

export type TransactionsView = 'list' | 'table';

interface TransactionsTableSettings {
  /** Ordered list of column ids the user wants visible. */
  visibleColumns: string[];
  /** Full column order (visible + hidden) used by the column-config UI. */
  columnOrder: string[];
  /** Preferred transactions view on narrow screens: compact list or the full table. */
  mobileView?: TransactionsView;
  /** Preferred transactions view on wide screens: compact list or the full table. */
  desktopView?: TransactionsView;
  /**
   * Optional filters the user added to the transactions filter bar (besides the
   * always-visible ones). Unknown ids are dropped client-side on read.
   */
  extraFilters?: string[];
  /** Shades non-editable cells on every row instead of only the hovered one. */
  alwaysShowLockedCells?: boolean;
  /** User-resized columns. Columns absent here keep their default width and flex to fill spare space. */
  columnWidths?: { id: string; widthPx: number }[];
}

interface TransactionsListSettings {
  /**
   * When true, the pinned "Upcoming" section (overdue + due within 3 days) is
   * hidden from the list view. Defaults to false (section visible).
   */
  hideUpcoming?: boolean;
}

interface TransactionFormSettings {
  /** Optional form fields the user turned on. A field holding a value is shown regardless. */
  optionalFields?: TransactionOptionalField[];
  /** Whether the transaction form may load map tiles and address search from OpenStreetMap. */
  mapPicker?: boolean;
  /** Whether the category picker lists only categories matching the transaction type. On when unset. */
  filterCategoriesByType?: boolean;
  /** Payment type preselected on new transactions. Credit card when unset. */
  defaultPaymentType?: PAYMENT_TYPES;
}

interface InvestmentTransactionsTableSettings {
  /** Ordered list of column ids the user wants visible. */
  visibleColumns: string[];
  /** Full column order (visible + hidden) used by the column-config UI. */
  columnOrder: string[];
}

export interface UiSettings {
  transactionsTable?: TransactionsTableSettings;
  transactionsList?: TransactionsListSettings;
  transactionForm?: TransactionFormSettings;
  investmentTransactionsTable?: InvestmentTransactionsTableSettings;
}

export interface IosAddExpenseSettings {
  /** Lists bank-connected accounts in the Add Expense shortcut. Off when unset. */
  showBankAccounts?: boolean;
  /** Categories hidden, with their subcategories, from the Add Expense shortcut. */
  excludedCategoryIds?: string[];
}

export interface UserSettingsSchema {
  locale?: SupportedLocale;
  dashboard?: {
    widgets: StoredDashboardWidget[];
    /** Gap between widgets. Standard when unset. */
    density?: DashboardDensity;
    /** Widgets stay where they are dropped instead of stacking upward. Off when unset. */
    freePlacement?: boolean;
  };
  /** Data-import preferences shared by the CSV and Budget Bakers Wallet wizards. */
  import?: {
    /**
     * Seeds the "update account balances from imported transactions" checkbox
     * on the import wizards' resolve steps. Each import execute writes the
     * chosen value back, so the next import remembers it. Off when unset.
     */
    recalculateAccountBalance?: boolean;
    /**
     * Category mappings remembered from finished imports, keyed by a fingerprint of the
     * source layout. One preset per fingerprint, newest first.
     */
    categoryMappingPresets?: CategoryMappingPreset[];
  };
  includeCreditLimitInStats?: boolean;
  /**
   * Let bank-sync transfer auto-linking pair a synced transaction with a
   * manually-created one. Off when unset.
   */
  matchTransfersWithManualAccounts?: boolean;
  /** Store bank transactions before they are booked. Off when unset. */
  importPendingBankTransactions?: boolean;
  /** UTC hours of the scheduled bank sync, at most two. 06:00 and 18:00 when unset. */
  bankSyncHoursUtc?: number[];
  sidebarSections?: SidebarSectionsConfig;
  calendarLayers?: CalendarLayersConfig;
  sidebarNav?: SidebarNavConfig;
  payeeExtractionUsesDescription?: boolean;
  /** Transactions sharing a raw merchant name before a Payee is auto-created. Defaults to 2. */
  payeePromotionThreshold?: 1 | 2 | 3;
  /** Day of month (1-28) a pay period starts on. Calendar month when unset. */
  payday?: number;
  unrealizedLossAlerts?: UnrealizedLossAlertsSettings;
  notifications?: NotificationPreferences;
  ui?: UiSettings;
  savedPivotViews?: SavedPivotView[];
  savedTransactionViews?: SavedTransactionView[];
  /** Header "Support" (donation) button visibility. Defaults to visible when unset. */
  showSupportButton?: boolean;
  /** Transaction rows show the payee's logo instead of the category icon. On when unset. */
  showPayeeLogos?: boolean;
  /**
   * Hide zero-balance accounts (and account groups emptied by that hiding) from the sidebar
   * Accounts panel. Defaults to visible/off when unset.
   */
  hideZeroBalances?: boolean;
  /** The sidebar Bank Accounts total counts accounts shared with the user. On when unset. */
  includeSharedAccountsInSidebarTotal?: boolean;
  /** Hides the "turn on smart tracking" tip on every tracker. */
  hideSmartTrackingTip?: boolean;
  accounts?: {
    /** Account preselected in the account pickers. `null` means the user explicitly cleared it. */
    defaultAccountId?: string | null;
    showArchivedInDropdowns?: boolean;
  };
  /** iOS-only preferences. */
  ios?: { addExpense?: IosAddExpenseSettings };
  /**
   * Categories whose spending counts as savings in the cash-flow analytics instead of as an
   * expense. Subcategories inherit from their parent. Empty or unset leaves cash flow unchanged.
   */
  savingsCategoryIds?: string[];
  /** Dashboard widgets (except Spending pace) include planned transactions and recurring payments. Off when unset. */
  forceIncludeScheduled?: boolean;
  /**
   * Categories whose spending is a tax. The money-flow chart shows it as its own branch instead
   * of as an expense. Subcategories inherit from their parent.
   * A category also covered by `savingsCategoryIds` counts as savings.
   */
  taxCategoryIds?: string[];
  /**
   * Categories listed in the picker for income transactions; the rest are listed for expenses.
   * Subcategories inherit from their parent. Empty or unset lists every category for both.
   */
  incomeCategoryIds?: string[];
  /** Custom category order: parent id (or `CATEGORY_ORDER_ROOT_KEY`) → child ids in display order. */
  categoryOrder?: CategoryOrder;
  currencyDisplay?: CurrencyDisplayPreference;
  colorTheme?: ColorThemeSettings;
  /** The user's IANA zone: decides which day transactions, reminders and analytics fall on. */
  timezone?: string;
  fire?: FireSettings;
  /** Server-written monthly FIRE settings snapshots, read by the pace comparison. */
  fireHistory?: FireSettingsSnapshot[];
  /**
   * Read-only here: the chat's history retention is written by `PUT /chat/settings`, which also
   * recomputes the thread expiries, and the server drops it from settings writes.
   */
  ai?: {
    chat?: {
      /** `null` keeps conversations until the user deletes them; unset is the 30-day default. */
      retentionDays?: ChatRetentionDays | null;
    };
  };
}

export const getUserSettings = async (): Promise<UserSettingsSchema> => {
  const result = await api.get('/user/settings');

  return result;
};

export const updateUserSettings = async (settings: UserSettingsSchema): Promise<UserSettingsSchema> => {
  const result = await api.put('/user/settings', settings);

  return result;
};

/** Arrays stay non-partial: the backend merge replaces them wholesale, so a
 * patched array must always be the full desired list. `NonNullable` keeps the
 * recursion working for optional properties – their `undefined` part would
 * otherwise fail the `extends object` check and leave the field required-deep. */
type DeepPartial<T> = {
  [K in keyof T]?: NonNullable<T[K]> extends (infer U)[]
    ? U[]
    : NonNullable<T[K]> extends object
      ? DeepPartial<NonNullable<T[K]>>
      : T[K];
};

type UserSettingsPatch = DeepPartial<UserSettingsSchema>;

/**
 * Partial settings update: only the keys present in `patch` change, the server
 * deep-merges the rest from its stored value and returns the merged settings.
 * Use this instead of `updateUserSettings` for slice updates — sending the
 * whole object built from a possibly-stale cache loses concurrent writes from
 * other tabs or in-flight mutations.
 */
export const patchUserSettings = async (patch: UserSettingsPatch): Promise<UserSettingsSchema> => {
  const result = await api.patch('/user/settings', patch);

  return result;
};
