import { SUPPORTED_LOCALES } from '@bt/shared/i18n/locales';
import {
  AIConnectionInfo,
  AI_CUSTOM_INSTRUCTIONS_MAX_LENGTH,
  CALENDAR_LAYERS,
  AI_FEATURE,
  AI_PROVIDER,
  CATEGORY_ORDER_ROOT_KEY,
  COLOR_THEME_BACKGROUNDS,
  COLOR_THEME_HEX_PATTERN,
  COLOR_THEME_IDS,
  COLOR_THEME_STRENGTHS,
  CURRENCY_DISPLAY_PREFERENCES,
  type CalendarLayersConfig,
  type CategoryMappingPreset,
  type ColorThemeSettings,
  DASHBOARD_DENSITIES,
  DASHBOARD_GRID_COLS,
  DASHBOARD_WIDGET_MAX_H,
  type Equals,
  type Expect,
  FIRE_HISTORY_BASELINE_MONTH,
  FIRE_HISTORY_MAX_ENTRIES,
  FIRE_LIMITS,
  FIRE_MAX_EXCLUDED_CATEGORIES,
  FIRE_TARGET_TYPES,
  type FireSettings,
  type FireSettingsSnapshot,
  MAX_AI_CONNECTIONS,
  MAX_CATEGORY_MAPPING_PRESETS,
  MAX_SAVED_TRANSACTION_VIEWS,
  type MutuallyAssignable,
  type NotificationPreferences,
  PAYMENT_TYPES,
  PIVOT_GRANULARITIES,
  PIVOT_MEASURES,
  PIVOT_ROW_DIMENSIONS,
  RecordId,
  REVIEW_MAX_REQUIRED_TAGS,
  type ReviewSettings,
  SAVED_PIVOT_VIEW_NAME_MAX_LENGTH,
  SAVED_TRANSACTION_VIEW_NAME_MAX_LENGTH,
  SETUP_GOALS,
  SETUP_HOLDINGS,
  SETUP_TAG_SETS,
  type SetupAnswers,
  SORT_DIRECTIONS,
  type SavedPivotView,
  type SavedTransactionView,
  type SidebarNavConfig,
  type SidebarNavLayoutItem,
  type SidebarSectionsConfig,
  TRANSACTION_DATE_PRESETS,
  TRANSACTION_OPTIONAL_FIELDS,
  TRANSACTION_SORT_FIELD,
  UNREALIZED_LOSS_ALERT_LIMITS,
  type UnrealizedLossAlertsSettings,
} from '@bt/shared/types';
import { dateRange, withDateOrder } from '@common/lib/zod/custom-types';
import { IdColumn } from '@common/types/id-column';
import {
  baseUrlField,
  modelField,
  nameField,
  reasoningEffortField,
} from '@controllers/user-settings/ai-connections/connection-field-schemas';
import { userSettingsCache } from '@services/user-settings/user-settings-cache';
import {
  Table,
  Column,
  Model,
  ForeignKey,
  DataType,
  BelongsTo,
  Index,
  AfterSave,
  AfterDestroy,
  AfterBulkCreate,
  AfterBulkUpdate,
  AfterBulkDestroy,
} from 'sequelize-typescript';
import { z } from 'zod';

import Users from './users.model';

/** `connectionId: null` is an explicit pick of the included server model. */
const ZodAiFeatureConfigSchema = z.object({
  feature: z.enum(AI_FEATURE),
  connectionId: z.string().nullable(),
});

// Field constraints are shared with the create/update routes so a restored row can't be
// shaped differently from a created one.
const ZodAiConnectionSchema = z
  .object({
    id: z.string(),
    provider: z.enum(AI_PROVIDER),
    name: nameField,
    baseUrl: baseUrlField.optional(),
    reasoningEffort: reasoningEffortField.optional(),
    keyEncrypted: z.string().optional(),
    model: modelField,
    createdAt: z.iso.datetime(),
    status: z.enum(['valid', 'invalid']),
    lastValidatedAt: z.iso.datetime(),
    lastError: z.string().optional(),
    invalidatedAt: z.iso.datetime().optional(),
  })
  .superRefine((connection, ctx) => {
    // Native providers always dial their official API, so a stored base URL would be dead weight.
    if ((connection.provider === AI_PROVIDER.custom) !== Boolean(connection.baseUrl)) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'baseUrl must be set exactly when provider is custom',
      });
    }
    if (connection.provider !== AI_PROVIDER.custom && connection.reasoningEffort !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['reasoningEffort'],
        message: 'reasoningEffort is only allowed when provider is custom',
      });
    }
  });

export type StoredConnection = z.infer<typeof ZodAiConnectionSchema>;

const ZodAiSettingsSchema = z.object({
  featureConfigs: z.array(ZodAiFeatureConfigSchema).optional(),
  customInstructions: z.string().max(AI_CUSTOM_INSTRUCTIONS_MAX_LENGTH).optional(),
  /** List order is priority: the first dialable connection answers unconfigured features. */
  connections: z.array(ZodAiConnectionSchema).max(MAX_AI_CONNECTIONS).optional(),
});

const optionalFlag = z.boolean().optional();

// No `.default()`: unset reads from `NOTIFICATION_PREFERENCE_DEFAULTS`, and the PATCH merge keeps stored values.
// Only the top level is lenient, so the retired `{ enabled, types }` shape in old rows and archives is dropped,
// not rejected; the PATCH schema adds `.strict()` so a misspelled category fails instead of saving nothing.
const ZodNotificationPreferencesSchema = z.object({
  watchlistAlerts: z
    .strictObject({
      enabled: optionalFlag,
      inApp: optionalFlag,
      push: optionalFlag,
      browser: optionalFlag,
      email: optionalFlag,
    })
    .optional(),
  unrealizedLoss: z
    .strictObject({ inApp: optionalFlag, push: optionalFlag, browser: optionalFlag, email: optionalFlag })
    .optional(),
  subscriptionReminders: z
    .strictObject({
      enabled: optionalFlag,
      inApp: optionalFlag,
      push: optionalFlag,
      browser: optionalFlag,
      email: optionalFlag,
    })
    .optional(),
  invitations: z
    .strictObject({ enabled: optionalFlag, inApp: optionalFlag, push: optionalFlag, browser: optionalFlag })
    .optional(),
  appUpdates: z.strictObject({ enabled: optionalFlag }).optional(),
});

const uniqueList = <T extends z.ZodType>(item: T) =>
  z.array(item).refine((list) => new Set(list).size === list.length, { message: 'Values must be unique' });

export const ZodSetupAnswersSchema = z.object({
  goals: uniqueList(z.enum(SETUP_GOALS)),
  holdings: uniqueList(z.enum(SETUP_HOLDINGS)),
  tagSets: uniqueList(z.enum(SETUP_TAG_SETS)),
});

// The setup answers, applied once; `completedAt` marks the setup done.
const ZodOnboardingSetupSchema = z.object({
  answers: ZodSetupAnswersSchema,
  completedAt: z.iso.datetime(),
});

// Onboarding state schema for Quick Start feature
const ZodOnboardingStateSchema = z.object({
  completedTasks: z.array(z.string()).default([]),
  isDismissed: z.boolean().default(false),
  dismissedAt: z.iso.datetime().nullable().default(null),
  setup: ZodOnboardingSetupSchema.optional(),
  featureTourClosedAt: z.iso.datetime().optional(),
});

// Schema for partial updates - no defaults so only provided fields are included
export const ZodOnboardingStateUpdateSchema = z.object({
  completedTasks: z.array(z.string()).optional(),
  isDismissed: z.boolean().optional(),
  dismissedAt: z.iso.datetime().nullable().optional(),
  featureTourClosedAt: z.iso.datetime().optional(),
});

export type OnboardingStateSchema = z.infer<typeof ZodOnboardingStateSchema>;

export const DEFAULT_ONBOARDING_STATE: OnboardingStateSchema = {
  completedTasks: [],
  isDismissed: false,
  dismissedAt: null,
};

// Spike detection config keys that can appear in balance-trend widget config
const ZodSpikeConfigSchema = z.object({
  spikesEnabled: z.boolean().optional(),
  spikePercentThreshold: z.number().min(1).max(50).optional(),
  spikeAbsoluteThreshold: z.number().min(1).max(10000).optional(),
  spikeMaxCount: z.number().int().min(1).max(20).optional(),
});

const DASHBOARD_GRID_MAX_ROWS = 1000;
export const DASHBOARD_GRID_POSITION_KEYS = ['x', 'y', 'w', 'h'] as const;

const ZodDashboardWidgetSchema = z
  .object({
    widgetId: z.string(),
    // Absent from shipped iOS builds; filled in when merged into stored settings, and on the web's read.
    id: z.string().min(1).max(100).optional(),
    // Span-only entries have no position; the frontend places them on read.
    colSpan: z.number().int().min(1).max(3).optional(),
    rowSpan: z.number().int().min(1).max(2).optional(),
    x: z
      .number()
      .int()
      .min(0)
      .max(DASHBOARD_GRID_COLS - 1)
      .optional(),
    y: z.number().int().min(0).max(DASHBOARD_GRID_MAX_ROWS).optional(),
    w: z.number().int().min(1).max(DASHBOARD_GRID_COLS).optional(),
    h: z.number().int().min(1).max(DASHBOARD_WIDGET_MAX_H).optional(),
    config: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((widget, ctx) => {
    const positionKeyCount = DASHBOARD_GRID_POSITION_KEYS.filter((key) => widget[key] !== undefined).length;
    if (positionKeyCount !== 0 && positionKeyCount !== DASHBOARD_GRID_POSITION_KEYS.length) {
      ctx.addIssue({ code: 'custom', path: ['x'], message: 'x, y, w and h must be all present or all absent' });
    }

    if (widget.x !== undefined && widget.w !== undefined && widget.x + widget.w > DASHBOARD_GRID_COLS) {
      ctx.addIssue({ code: 'custom', path: ['w'], message: 'Widget overflows the grid' });
    }

    if (!widget.config) return;

    // Only balance-trend uses spike keys, but the schema is widget-agnostic, so
    // validate them on any widget that carries them and ignore unknown keys.
    const spikeKeys = Object.keys(ZodSpikeConfigSchema.shape);
    const hasSpikeKeys = spikeKeys.some((key) => key in widget.config!);

    if (hasSpikeKeys) {
      const result = ZodSpikeConfigSchema.safeParse(widget.config);
      if (!result.success) {
        for (const issue of result.error.issues) {
          ctx.addIssue({ ...issue, path: ['config', ...issue.path] });
        }
      }
    }
  });

const ZodDashboardWidgetsSchema = z.array(ZodDashboardWidgetSchema).superRefine((widgets, ctx) => {
  const ids = widgets.flatMap((widget) => (widget.id ? [widget.id] : []));
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Widget ids must be unique' });
});

const ZodDashboardSettingsSchema = z.object({
  widgets: ZodDashboardWidgetsSchema.default([]),
  density: z.enum(DASHBOARD_DENSITIES).optional(),
  freePlacement: z.boolean().optional(),
});

// Per-section visibility for the sidebar's Accounts panel. The "Bank Accounts"
// section is always visible and intentionally not configurable here.
const ZodSidebarSectionsSchema = z.object({
  portfolios: z.boolean().default(true),
  ventures: z.boolean().default(true),
  vehicles: z.boolean().default(true),
  loans: z.boolean().default(true),
  assets: z.boolean().default(true),
});

// Unset layers are shown, so a stored row only carries the ones a user switched.
const ZodCalendarLayersSchema = z.partialRecord(z.enum(CALENDAR_LAYERS), z.boolean());

const ZodColorThemeHexSchema = z.string().regex(COLOR_THEME_HEX_PATTERN);

const ZodCustomColorThemeSchema = z.object({
  accent: ZodColorThemeHexSchema,
  darkAccent: ZodColorThemeHexSchema.nullable(),
  background: z.enum(COLOR_THEME_BACKGROUNDS),
  strength: z.enum(COLOR_THEME_STRENGTHS),
});

// No `.default()`: the PATCH deep merge would write defaults over stored values.
const ZodColorThemeSchema = z.object({
  light: z.enum(COLOR_THEME_IDS).optional(),
  dark: z.enum(COLOR_THEME_IDS).optional(),
  separateDark: z.boolean().optional(),
  custom: ZodCustomColorThemeSchema.optional(),
});

// No `.default()`: the PATCH deep merge would write defaults over stored values.
const ZodSidebarNavSchema = z.object({
  dashboard: optionalFlag,
  accountsList: optionalFlag,
  loans: optionalFlag,
  investments: optionalFlag,
  venture: optionalFlag,
  transactionsList: optionalFlag,
  review: optionalFlag,
  transactionGroups: optionalFlag,
  optimizations: optionalFlag,
  automations: optionalFlag,
  calendar: optionalFlag,
  budget: optionalFlag,
  goals: optionalFlag,
  trackers: optionalFlag,
  recurringPayments: optionalFlag,
  analytics: optionalFlag,
});

const SIDEBAR_NAV_LAYOUT_MAX_ITEMS = 50;

// Plain strings, not an enum: removing a page from the menu would make every stored layout that
// names it invalid, and the whole settings row is re-validated on each PATCH.
const ZodSidebarNavLayoutIdSchema = z.string().min(1).max(64);
const ZodSidebarNavLayoutSchema = z
  .array(
    z.object({
      id: ZodSidebarNavLayoutIdSchema,
      children: z.array(ZodSidebarNavLayoutIdSchema).max(SIDEBAR_NAV_LAYOUT_MAX_ITEMS).optional(),
    }),
  )
  .max(SIDEBAR_NAV_LAYOUT_MAX_ITEMS);
const ZodSidebarSectionsOrderSchema = z.array(ZodSidebarNavLayoutIdSchema).max(SIDEBAR_NAV_LAYOUT_MAX_ITEMS);

const ZodColumnWidthSchema = z.object({ id: z.string(), widthPx: z.number().int().positive().max(5000) });

// Column ids are plain strings (not an enum) on purpose: the column set is a
// frontend concern and may grow without a backend deploy. Unknown ids are
// dropped client-side on read, so stale entries are harmless.
const ZodTransactionsTableSettingsSchema = z.object({
  visibleColumns: z.array(z.string()).default([]),
  columnOrder: z.array(z.string()).default([]),
  mobileView: z.enum(['list', 'table']).optional(),
  desktopView: z.enum(['list', 'table']).optional(),
  /** Filters added on top of the always-visible ones. Plain strings, like column ids. */
  extraFilters: z.array(z.string()).optional(),
  /** Shades non-editable cells on every row instead of only the hovered one. */
  alwaysShowLockedCells: z.boolean().optional(),
  /** User-resized column widths. An array, not a record: the PATCH deep merge replaces arrays, so dropped entries stay dropped. */
  columnWidths: z.array(ZodColumnWidthSchema).max(100).optional(),
});

const ZodInvestmentTransactionsTableSettingsSchema = z.object({
  visibleColumns: z.array(z.string()).default([]),
  columnOrder: z.array(z.string()).default([]),
});

// List-view-only preferences for /records (the table view has its own schema).
const ZodTransactionsListSettingsSchema = z.object({
  /** Hides the pinned "Upcoming" section (overdue + due within 3 days). Defaults to false. */
  hideUpcoming: z.boolean().optional(),
});

// Transaction-form-only preferences.
const ZodTransactionFormSettingsSchema = z.object({
  /** Optional form fields the user turned on. A field holding a value is shown regardless. */
  optionalFields: z.array(z.enum(TRANSACTION_OPTIONAL_FIELDS)).optional(),
  /** Whether the transaction form may load map tiles and address search from OpenStreetMap. */
  mapPicker: z.boolean().optional(),
  /** Whether the category picker lists only categories matching the transaction type. On when unset. */
  filterCategoriesByType: z.boolean().optional(),
  /** Payment type preselected on new transactions. Credit card when unset. */
  defaultPaymentType: z.enum(PAYMENT_TYPES).optional(),
});

// UI-state preferences (table layouts, view modes). Functional settings keep
// their own top-level keys; this namespace is only for presentation state.
const ZodUiSettingsSchema = z.object({
  transactionsTable: ZodTransactionsTableSettingsSchema.optional(),
  transactionsList: ZodTransactionsListSettingsSchema.optional(),
  transactionForm: ZodTransactionFormSettingsSchema.optional(),
  investmentTransactionsTable: ZodInvestmentTransactionsTableSettingsSchema.optional(),
});

// A category mapping remembered from a finished import, keyed by a fingerprint of the source
// layout. Untrusted client input, so the per-value union is validated in full.
const ZodCategoryMappingPresetSchema = z.object({
  fingerprint: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(64).optional(),
  categoryMapping: z.record(
    z.string(),
    z.union([
      z.object({ action: z.literal('create-new') }),
      z.object({ action: z.literal('link-existing'), categoryId: z.string().min(1) }),
    ]),
  ),
  updatedAt: z.string(),
});

// Data-import defaults. `recalculateAccountBalance` only seeds the "update account balances
// from imported transactions" checkbox; the execute request's `recalculateBalance` is what
// actually applies.
const ZodImportSettingsSchema = z.object({
  recalculateAccountBalance: z.boolean().optional(),
  categoryMappingPresets: z.array(ZodCategoryMappingPresetSchema).max(MAX_CATEGORY_MAPPING_PRESETS).optional(),
});

// Account-picker defaults. `defaultAccountId` pre-selects account pickers, null means cleared.
// `showArchivedInDropdowns` also offers archived accounts in those pickers, off by default.
const ZodAccountsSettingsSchema = z.object({
  // Plain z.uuid(), not recordId(): the branded RecordId output breaks the
  // DeepPartial-based SettingsPatchSchemaIsInSync assertion below.
  defaultAccountId: z.uuid().nullable().optional(),
  showArchivedInDropdowns: z.boolean().optional(),
});

const IOS_ADD_EXPENSE_MAX_EXCLUDED_CATEGORIES = 500;

// iOS-only preferences for the Add Expense shortcut. `showBankAccounts` lists bank-connected
// accounts, hidden when unset. `excludedCategoryIds` hides those categories and their subtrees,
// so categories created later are shown.
const ZodIosSettingsSchema = z.object({
  addExpense: z
    .object({
      showBankAccounts: z.boolean().optional(),
      excludedCategoryIds: z.array(z.uuid()).max(IOS_ADD_EXPENSE_MAX_EXCLUDED_CATEGORIES).optional(),
    })
    .optional(),
});

// A saved Pivot Report "view", persisted in the settings JSONB with no dedicated table.
// Reuses `dateRange()` + `withDateOrder()` so a saved view can't hold a range the live
// report would 400 on.
const ZodSavedPivotViewConfigSchema = withDateOrder(
  z.object({
    // Enum members come from the shared pivot tuples so a persisted view can never accept a
    // dimension/granularity the report itself rejects.
    rowDimension: z.enum(PIVOT_ROW_DIMENSIONS),
    granularity: z.enum(PIVOT_GRANULARITIES),
    measure: z.enum(PIVOT_MEASURES),
    ...dateRange({ required: true }),
    accountIds: z.array(z.string()).optional(),
    categoryIds: z.array(z.string()).optional(),
    payeeIds: z.array(z.string()).optional(),
    heatmap: z.boolean().default(false),
    showDelta: z.boolean().default(true),
  }),
);

const ZodSavedPivotViewSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(SAVED_PIVOT_VIEW_NAME_MAX_LENGTH),
  config: ZodSavedPivotViewConfigSchema,
});

const ZodSavedTransactionViewSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(SAVED_TRANSACTION_VIEW_NAME_MAX_LENGTH),
  filters: z.record(z.string(), z.unknown()),
  sorting: z.object({ sortBy: z.enum(TRANSACTION_SORT_FIELD), order: z.enum(SORT_DIRECTIONS) }).optional(),
  datePreset: z.enum(TRANSACTION_DATE_PRESETS).optional(),
});

// A parent category id, or `CATEGORY_ORDER_ROOT_KEY` for the top-level list.
const ZodCategoryOrderKeySchema = z
  .string()
  .refine((key) => key === CATEGORY_ORDER_ROOT_KEY || z.uuid().safeParse(key).success);

const fireRange = ({ key }: { key: keyof typeof FIRE_LIMITS }) =>
  z.number().min(FIRE_LIMITS[key].min).max(FIRE_LIMITS[key].max);

const FIRE_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

// No `.default()` anywhere: the PATCH deep merge would write defaults over stored values.
const ZodFireSettingsSchema = z.object({
  annualSpendingOverride: z.number().min(0).nullable().optional(),
  monthlyContributionOverride: z.number().nullable().optional(),
  spendingExcludedCategoryIds: z.array(z.uuid()).max(FIRE_MAX_EXCLUDED_CATEGORIES).optional(),
  includeVentures: z.boolean().optional(),
  includeVehicles: z.boolean().optional(),
  includeLoans: z.boolean().optional(),
  includeRealAssets: z.boolean().optional(),
  returnIndicatorId: z.string().max(64).optional(),
  customReturnPct: fireRange({ key: 'customReturnPct' }).nullable().optional(),
  inflationPct: fireRange({ key: 'inflationPct' }).optional(),
  withdrawalRatePct: fireRange({ key: 'withdrawalRatePct' }).optional(),
  leanMultiplier: fireRange({ key: 'leanMultiplier' }).optional(),
  fatMultiplier: fireRange({ key: 'fatMultiplier' }).optional(),
  baristaMonthlyIncome: z.number().min(0).nullable().optional(),
  birthYear: fireRange({ key: 'birthYear' }).int().nullable().optional(),
  coastTargetAge: fireRange({ key: 'coastTargetAge' }).int().optional(),
  targetType: z.enum(FIRE_TARGET_TYPES).optional(),
  paceAnchor: z.string().regex(FIRE_MONTH_REGEX).nullable().optional(),
});

const ZodFireSettingsSnapshotSchema = z.object({
  month: z.string().refine((month) => month === FIRE_HISTORY_BASELINE_MONTH || FIRE_MONTH_REGEX.test(month)),
  fire: ZodFireSettingsSchema,
});

const ZodTimezoneSchema = z.string().min(1).max(64);

// Day of month a pay period starts on; 1 (calendar month) when unset. Capped at 28 so every month has it.
const ZodPaydaySchema = z.number().int().min(1).max(28);

// Opt-in. Unset thresholds fall back to `UNREALIZED_LOSS_ALERT_DEFAULTS`; no `.default()` so the PATCH merge keeps stored values.
const ZodUnrealizedLossAlertsSchema = z.object({
  enabled: z.boolean().optional(),
  percentThreshold: z
    .number()
    .min(UNREALIZED_LOSS_ALERT_LIMITS.percentThreshold.min)
    .max(UNREALIZED_LOSS_ALERT_LIMITS.percentThreshold.max)
    .optional(),
  amountThreshold: z
    .number()
    .min(UNREALIZED_LOSS_ALERT_LIMITS.amountThreshold.min)
    .max(UNREALIZED_LOSS_ALERT_LIMITS.amountThreshold.max)
    .optional(),
});

// No `.default()`: the PATCH deep merge would write defaults over stored values.
const ZodReviewSettingsSchema = z.object({
  newPayees: z.boolean().optional(),
  uncategorized: z.boolean().optional(),
  assetPayments: z.boolean().optional(),
  transfers: z.boolean().optional(),
  checkBankSync: z.boolean().optional(),
  checkImports: z.boolean().optional(),
  checkMcp: z.boolean().optional(),
  requiredTagIds: z.array(z.uuid()).max(REVIEW_MAX_REQUIRED_TAGS).optional(),
});

export const ZodSettingsSchema = z.object({
  locale: z.enum(SUPPORTED_LOCALES).default(SUPPORTED_LOCALES.ENGLISH),
  ai: ZodAiSettingsSchema.optional(),
  notifications: ZodNotificationPreferencesSchema.optional(),
  onboarding: ZodOnboardingStateSchema.optional(),
  dashboard: ZodDashboardSettingsSchema.optional(),
  includeCreditLimitInStats: z.boolean().optional(),
  sidebarSections: ZodSidebarSectionsSchema.optional(),
  sidebarNav: ZodSidebarNavSchema.optional(),
  sidebarNavLayout: ZodSidebarNavLayoutSchema.optional(),
  sidebarSectionsOrder: ZodSidebarSectionsOrderSchema.optional(),
  calendarLayers: ZodCalendarLayersSchema.optional(),
  ui: ZodUiSettingsSchema.optional(),
  import: ZodImportSettingsSchema.optional(),
  accounts: ZodAccountsSettingsSchema.optional(),
  ios: ZodIosSettingsSchema.optional(),
  savedPivotViews: z.array(ZodSavedPivotViewSchema).optional(),
  savedTransactionViews: z.array(ZodSavedTransactionViewSchema).max(MAX_SAVED_TRANSACTION_VIEWS).optional(),
  // When true, Payee extraction falls back to the transaction description/note when the
  // provider's merchant field is empty. Off by default because Monobank's `counterName` is
  // empty for most card purchases, so it has to be an opt-in.
  payeeExtractionUsesDescription: z.boolean().optional(),
  // How many transactions must share a raw merchant name before a Payee is auto-created from it.
  // Banks that embed reference numbers in the counterparty string would otherwise spawn one Payee
  // per row at 1, so 2 is the default.
  payeePromotionThreshold: z.number().int().min(1).max(3).optional(),
  // Header "Support" (donation) button. Visible when unset; users opt out in Appearance settings.
  showSupportButton: z.boolean().optional(),
  // Transaction rows show the payee's logo instead of the category icon when the payee has one. On when unset.
  showPayeeLogos: z.boolean().optional(),
  // When true, the sidebar Accounts panel hides accounts whose display balance is
  // zero, and hides any account group left with no non-zero account. Off by default.
  hideZeroBalances: z.boolean().optional(),
  // The sidebar Bank Accounts total counts accounts shared with the user. On when unset.
  includeSharedAccountsInSidebarTotal: z.boolean().optional(),
  // Hides the "turn on smart tracking" tip on every tracker's Transactions tab.
  hideSmartTrackingTip: z.boolean().optional(),
  // When true, manual (`system`) accounts are offered as candidates to the bank-sync transfer
  // matcher. Opt-in because linking turns a manually recorded row into a transfer leg, and
  // transfer legs carry no category, so the row disappears from category stats.
  matchTransfersWithManualAccounts: z.boolean().optional(),
  // When true, Enable Banking sync stores PDNG/HOLD payloads before the bank books them.
  // Off by default: pending payloads often lack the merchant and final text.
  importPendingBankTransactions: z.boolean().optional(),
  // UTC hours at which the bank-sync cron syncs this user; 06:00 and 18:00 when unset.
  // The same hour twice means one sync a day.
  bankSyncHoursUtc: z.array(z.number().int().min(0).max(23)).length(2).optional(),
  // Categories whose legs leave the cash-flow report entirely, so money moved into them counts as
  // savings rather than spend. Descendants are expanded server-side. Plain z.uuid(), not
  // recordId(): the branded RecordId output breaks the SettingsPatchSchemaIsInSync assertion below.
  savingsCategoryIds: z.array(z.uuid()).optional(),
  // Dashboard widgets count planned transactions and recurring payments whatever their own toggle
  // says. Stored only: the frontend sends the stats flags.
  forceIncludeScheduled: z.boolean().optional(),
  // Categories whose spend is a tax. Stored only: the frontend analytics decide how to present it.
  taxCategoryIds: z.array(z.uuid()).optional(),
  // Categories offered for income transactions; every other category is offered for expenses.
  // Stored only: the frontend category picker applies it.
  incomeCategoryIds: z.array(z.uuid()).optional(),
  // Custom category order: parent id (or `CATEGORY_ORDER_ROOT_KEY`) → child ids in display order.
  // Stored only: the frontend sorts by it, falling back to alphabetical for unlisted categories.
  categoryOrder: z.record(ZodCategoryOrderKeySchema, z.array(z.uuid())).optional(),
  currencyDisplay: z.enum(CURRENCY_DISPLAY_PREFERENCES).optional(),
  colorTheme: ZodColorThemeSchema.refine(
    (theme) => !!theme.custom || (theme.light !== 'custom' && theme.dark !== 'custom'),
    { message: 'A custom color theme needs its custom colors' },
  ).optional(),
  fire: ZodFireSettingsSchema.optional(),
  // Server-owned, oldest first: written by the PATCH that changes `fire`.
  fireHistory: z.array(ZodFireSettingsSnapshotSchema).max(FIRE_HISTORY_MAX_ENTRIES).optional(),
  payday: ZodPaydaySchema.optional(),
  unrealizedLossAlerts: ZodUnrealizedLossAlertsSchema.optional(),
  review: ZodReviewSettingsSchema.optional(),
  // The user's IANA zone: decides which day transactions, reminders and analytics fall on.
  // While unset, a request's valid `X-Timezone` header is used and stored (shipped iOS builds send it).
  timezone: ZodTimezoneSchema.optional(),
});

export type SettingsSchema = z.infer<typeof ZodSettingsSchema>;

export type StoredAiSettings = NonNullable<SettingsSchema['ai']>;

/**
 * Partial settings update (PATCH): every field optional and no defaults. Zod's `.partial()`
 * still injects defaults for absent keys, and the deep merge would then clobber stored arrays
 * with empty ones. Arrays stay non-partial because the merge replaces them wholesale.
 */
export const ZodSettingsPatchSchema = z.object({
  locale: z.enum(SUPPORTED_LOCALES).optional(),
  ai: z
    .object({
      customInstructions: z.string().max(AI_CUSTOM_INSTRUCTIONS_MAX_LENGTH).optional(),
    })
    .optional(),
  notifications: ZodNotificationPreferencesSchema.strict().optional(),
  dashboard: ZodDashboardSettingsSchema.extend({ widgets: ZodDashboardWidgetsSchema.optional() }).optional(),
  includeCreditLimitInStats: z.boolean().optional(),
  sidebarSections: z
    .object({
      portfolios: z.boolean().optional(),
      ventures: z.boolean().optional(),
      vehicles: z.boolean().optional(),
      loans: z.boolean().optional(),
      assets: z.boolean().optional(),
    })
    .optional(),
  sidebarNav: ZodSidebarNavSchema.optional(),
  sidebarNavLayout: ZodSidebarNavLayoutSchema.optional(),
  sidebarSectionsOrder: ZodSidebarSectionsOrderSchema.optional(),
  calendarLayers: ZodCalendarLayersSchema.optional(),
  ui: z
    .object({
      transactionsTable: z
        .object({
          visibleColumns: z.array(z.string()).optional(),
          columnOrder: z.array(z.string()).optional(),
          mobileView: z.enum(['list', 'table']).optional(),
          desktopView: z.enum(['list', 'table']).optional(),
          extraFilters: z.array(z.string()).optional(),
          alwaysShowLockedCells: z.boolean().optional(),
          columnWidths: z.array(ZodColumnWidthSchema).max(100).optional(),
        })
        .optional(),
      transactionsList: z
        .object({
          hideUpcoming: z.boolean().optional(),
        })
        .optional(),
      transactionForm: z
        .object({
          optionalFields: z.array(z.enum(TRANSACTION_OPTIONAL_FIELDS)).optional(),
          mapPicker: z.boolean().optional(),
          filterCategoriesByType: z.boolean().optional(),
          defaultPaymentType: z.enum(PAYMENT_TYPES).optional(),
        })
        .optional(),
      investmentTransactionsTable: z
        .object({
          visibleColumns: z.array(z.string()).optional(),
          columnOrder: z.array(z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
  import: z
    .object({
      recalculateAccountBalance: z.boolean().optional(),
      // Same element schema as `ZodSettingsSchema`, so the two can't drift.
      categoryMappingPresets: z.array(ZodCategoryMappingPresetSchema).max(MAX_CATEGORY_MAPPING_PRESETS).optional(),
    })
    .optional(),
  accounts: ZodAccountsSettingsSchema.optional(),
  ios: ZodIosSettingsSchema.optional(),
  // Same element schema as `ZodSettingsSchema`, defaults and all, so the two can't drift.
  savedPivotViews: z.array(ZodSavedPivotViewSchema).optional(),
  savedTransactionViews: z.array(ZodSavedTransactionViewSchema).max(MAX_SAVED_TRANSACTION_VIEWS).optional(),
  payeeExtractionUsesDescription: z.boolean().optional(),
  payeePromotionThreshold: z.number().int().min(1).max(3).optional(),
  showSupportButton: z.boolean().optional(),
  showPayeeLogos: z.boolean().optional(),
  hideZeroBalances: z.boolean().optional(),
  includeSharedAccountsInSidebarTotal: z.boolean().optional(),
  hideSmartTrackingTip: z.boolean().optional(),
  matchTransfersWithManualAccounts: z.boolean().optional(),
  importPendingBankTransactions: z.boolean().optional(),
  bankSyncHoursUtc: z.array(z.number().int().min(0).max(23)).length(2).optional(),
  savingsCategoryIds: z.array(z.uuid()).optional(),
  forceIncludeScheduled: z.boolean().optional(),
  taxCategoryIds: z.array(z.uuid()).optional(),
  incomeCategoryIds: z.array(z.uuid()).optional(),
  categoryOrder: z.record(ZodCategoryOrderKeySchema, z.array(z.uuid()).optional()).optional(),
  currencyDisplay: z.enum(CURRENCY_DISPLAY_PREFERENCES).optional(),
  colorTheme: ZodColorThemeSchema.extend({ custom: ZodCustomColorThemeSchema.partial().optional() }).optional(),
  fire: ZodFireSettingsSchema.optional(),
  payday: ZodPaydaySchema.optional(),
  unrealizedLossAlerts: ZodUnrealizedLossAlertsSchema.optional(),
  review: ZodReviewSettingsSchema.optional(),
  timezone: ZodTimezoneSchema.optional(),
});

export type SettingsPatchSchema = z.infer<typeof ZodSettingsPatchSchema>;

/** `NonNullable` keeps the recursion working for optional properties. */
type DeepPartial<T> = {
  [K in keyof T]?: NonNullable<T[K]> extends (infer U)[]
    ? U[]
    : NonNullable<T[K]> extends object
      ? DeepPartial<NonNullable<T[K]>>
      : T[K];
};

type PatchableSettings = Omit<SettingsSchema, 'onboarding' | 'ai' | 'fireHistory'> & {
  ai?: Omit<NonNullable<SettingsSchema['ai']>, 'connections' | 'featureConfigs'>;
};

/**
 * Compile-time drift guard: `ZodSettingsPatchSchema` must infer exactly the deep-partial of
 * `PatchableSettings`, so a new settings field can't be silently stripped from patches.
 *
 * @public exported only so the assertion isn't flagged as unused.
 */
export type SettingsPatchSchemaIsInSync = Expect<Equals<SettingsPatchSchema, DeepPartial<PatchableSettings>>>;

/** @public exported only so the assertion isn't flagged as unused. */
export type UnrealizedLossAlertsSchemaIsInSync = Expect<
  Equals<z.infer<typeof ZodUnrealizedLossAlertsSchema>, UnrealizedLossAlertsSettings>
>;

/** @public exported only so the assertion isn't flagged as unused. */
export type ReviewSettingsSchemaIsInSync = Expect<Equals<z.infer<typeof ZodReviewSettingsSchema>, ReviewSettings>>;

/** @public exported only so the assertion isn't flagged as unused. */
export type NotificationPreferencesSchemaIsInSync = Expect<
  Equals<z.infer<typeof ZodNotificationPreferencesSchema>, NotificationPreferences>
>;

/** @public exported only so the assertion isn't flagged as unused. */
export type FireSettingsSchemaIsInSync = Expect<Equals<z.infer<typeof ZodFireSettingsSchema>, FireSettings>>;

/** @public exported only so the assertion isn't flagged as unused. */
export type FireSettingsSnapshotSchemaIsInSync = Expect<
  Equals<z.infer<typeof ZodFireSettingsSnapshotSchema>, FireSettingsSnapshot>
>;

/**
 * Compile-time drift guard: the persisted saved-pivot-view schema must infer exactly the shared
 * `SavedPivotView` contract the frontend also builds against.
 *
 * @public exported only so the assertion isn't flagged as unused.
 */
export type SavedPivotViewSchemaIsInSync = Expect<Equals<z.infer<typeof ZodSavedPivotViewSchema>, SavedPivotView>>;

/**
 * `MutuallyAssignable`, not `Equals`: Zod infers the sorting enums as member unions. `Required`
 * makes a key missing on either side fail, which mutual assignability alone lets through.
 *
 * @public exported only so the assertion isn't flagged as unused.
 */
export type SavedTransactionViewSchemaIsInSync = Expect<
  MutuallyAssignable<Required<z.infer<typeof ZodSavedTransactionViewSchema>>, Required<SavedTransactionView>>
>;

/**
 * Compile-time drift guard: the persisted category preset must infer exactly the shared
 * `CategoryMappingPreset` contract the frontend also builds against.
 *
 * @public exported only so the assertion isn't flagged as unused.
 */
export type CategoryMappingPresetSchemaIsInSync = Expect<
  Equals<z.infer<typeof ZodCategoryMappingPresetSchema>, CategoryMappingPreset>
>;

/**
 * Compile-time drift guard: the sidebar-sections schema must infer exactly the shared
 * `SidebarSectionsConfig` contract the frontend also reads.
 *
 * @public exported only so the assertion isn't flagged as unused.
 */
export type SidebarSectionsSchemaIsInSync = Expect<
  Equals<z.infer<typeof ZodSidebarSectionsSchema>, SidebarSectionsConfig>
>;

/** @public exported only so the assertion isn't flagged as unused. */
export type SidebarNavSchemaIsInSync = Expect<Equals<z.infer<typeof ZodSidebarNavSchema>, SidebarNavConfig>>;

/** @public exported only so the assertion isn't flagged as unused. */
export type SidebarNavLayoutSchemaIsInSync = Expect<
  Equals<z.infer<typeof ZodSidebarNavLayoutSchema>, SidebarNavLayoutItem[]>
>;

/** @public exported only so the assertion isn't flagged as unused. */
export type CalendarLayersSchemaIsInSync = Expect<
  Equals<z.infer<typeof ZodCalendarLayersSchema>, CalendarLayersConfig>
>;

/** @public exported only so the assertion isn't flagged as unused. */
export type ColorThemeSchemaIsInSync = Expect<Equals<z.infer<typeof ZodColorThemeSchema>, ColorThemeSettings>>;

/** @public exported only so the assertion isn't flagged as unused. */
export type SetupAnswersSchemaIsInSync = Expect<Equals<z.infer<typeof ZodSetupAnswersSchema>, SetupAnswers>>;

/**
 * Compile-time drift guard: a stored connection and the `AIConnectionInfo` the API returns
 * declare the same fields apart from how the key is represented. `provider` is checked
 * separately because Zod infers the enum member union, which `Equals` rejects.
 *
 * @public exported only so the assertion isn't flagged as unused.
 */
export type AiConnectionSchemaIsInSync = Expect<
  Equals<Omit<StoredConnection, 'keyEncrypted' | 'provider'>, Omit<AIConnectionInfo, 'hasApiKey' | 'provider'>>
>;

/** @public exported only so the assertion isn't flagged as unused. */
export type AiConnectionProviderIsInSync = Expect<
  MutuallyAssignable<StoredConnection['provider'], AIConnectionInfo['provider']>
>;

export const DEFAULT_SETTINGS: SettingsSchema = {
  locale: SUPPORTED_LOCALES.ENGLISH,
  includeCreditLimitInStats: false,
};

@Table({
  tableName: 'UserSettings',
  freezeTableName: true,
  timestamps: true,
})
export default class UserSettings extends Model {
  @Column(IdColumn())
  declare id: RecordId;

  @ForeignKey(() => Users)
  // One settings row per user; without it concurrent first-writes could insert
  // duplicate rows and silently lose settings.
  @Index({ name: 'user_settings_user_id_unique', unique: true })
  @Column({
    allowNull: false,
    type: DataType.INTEGER,
  })
  userId!: number;

  @BelongsTo(() => Users)
  user!: Users;

  @Column({
    type: DataType.JSONB,
    allowNull: false,
    defaultValue: DEFAULT_SETTINGS,
  })
  settings!: SettingsSchema;

  @Column({
    allowNull: false,
    type: DataType.DATE,
    defaultValue: DataType.NOW,
  })
  declare createdAt: Date;

  @Column({
    allowNull: false,
    type: DataType.DATE,
    defaultValue: DataType.NOW,
  })
  declare updatedAt: Date;

  @AfterSave
  @AfterDestroy
  static invalidateCacheForRow(instance: UserSettings) {
    return userSettingsCache.invalidate({ userId: instance.userId });
  }

  @AfterBulkCreate
  static invalidateCacheForBulkCreate(instances: UserSettings[]) {
    return userSettingsCache.invalidateMany({ userIds: instances.map((i) => i.userId) });
  }

  @AfterBulkUpdate
  @AfterBulkDestroy
  static invalidateCacheForBulk(options?: { where?: unknown }) {
    return userSettingsCache.invalidateForBulkOptions({ options });
  }
}
