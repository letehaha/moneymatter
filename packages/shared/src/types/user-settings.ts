import type { SORT_DIRECTIONS } from './api';
import type { PivotGranularity, PivotMeasure, PivotRowDimension } from './stats/reports';
import type { TRANSACTION_SORT_FIELD } from './transactions/transactions';

// Transaction form fields the user can opt into showing, persisted in the user-settings JSONB.
export const TRANSACTION_OPTIONAL_FIELDS = ['externalUrl', 'externalReference', 'location', 'originalAmount'] as const;
export type TransactionOptionalField = (typeof TRANSACTION_OPTIONAL_FIELDS)[number];

// Max length of a saved Pivot view's user-facing name. Shared by the backend Zod
// schema and the client-side input cap so both reject the same overflow rather
// than the client letting the user type a name the server will 400 on.
export const SAVED_PIVOT_VIEW_NAME_MAX_LENGTH = 120;

// Scheduled bank-sync hours (UTC) for a user who has not set their own.
export const DEFAULT_BANK_SYNC_HOURS_UTC = [6, 18];

// A saved Pivot Report "view": the full configuration a user pinned so they can reopen the same
// cross-tab later. Persisted in the user-settings JSONB (no dedicated table); the backend Zod
// schema (`ZodSavedPivotViewConfigSchema`) is asserted to infer exactly this shape, so both
// ends share one contract.
export interface SavedPivotViewConfig {
  rowDimension: PivotRowDimension;
  granularity: PivotGranularity;
  measure: PivotMeasure;
  // Explicit period range as `yyyy-MM-dd` strings.
  from: string;
  to: string;
  accountIds?: string[];
  categoryIds?: string[];
  payeeIds?: string[];
  heatmap: boolean;
  showDelta: boolean;
}

export interface SavedPivotView {
  id: string;
  name: string;
  config: SavedPivotViewConfig;
}

export const SAVED_TRANSACTION_VIEW_NAME_MAX_LENGTH = 120;
export const MAX_SAVED_TRANSACTION_VIEWS = 50;

// Date ranges a saved Transactions view keeps rolling instead of pinning to fixed dates.
export const TRANSACTION_DATE_PRESETS = ['thisMonth', 'last3Months', 'last6Months', 'last12Months'] as const;
export type TransactionDatePreset = (typeof TRANSACTION_DATE_PRESETS)[number];

export interface SavedTransactionView {
  id: string;
  name: string;
  // The Transactions page's filter state as JSON. Backup restore remaps the id arrays it holds, so
  // a new id-carrying filter must be added to `remapSavedTransactionViewIds`.
  filters: Record<string, unknown>;
  sorting?: { sortBy: TRANSACTION_SORT_FIELD; order: SORT_DIRECTIONS };
  // When set, the range is recomputed on apply and the stored start/end are ignored.
  datePreset?: TransactionDatePreset;
}

// Per-section visibility for the sidebar's Accounts panel (Bank Accounts is always shown and
// intentionally absent). Persisted in the user-settings JSONB; the backend Zod schema
// (`ZodSidebarSectionsSchema`) is asserted to infer exactly this shape, so both ends share
// one contract and cannot drift.
export interface SidebarSectionsConfig {
  portfolios: boolean;
  ventures: boolean;
  vehicles: boolean;
  loans: boolean;
  assets: boolean;
}

// Pages the user can hide from the sidebar menu. Each is visible unless its value is `false`.
export interface SidebarNavConfig {
  dashboard?: boolean;
  accountsList?: boolean;
  loans?: boolean;
  investments?: boolean;
  venture?: boolean;
  transactionsList?: boolean;
  review?: boolean;
  transactionGroups?: boolean;
  optimizations?: boolean;
  automations?: boolean;
  calendar?: boolean;
  budget?: boolean;
  goals?: boolean;
  trackers?: boolean;
  recurringPayments?: boolean;
  analytics?: boolean;
}
export type SidebarNavPageId = keyof SidebarNavConfig;

// One top-level entry of the sidebar menu, in display order: a page id, or a group id with its page ids.
// An empty layout means the default arrangement.
export interface SidebarNavLayoutItem {
  id: string;
  children?: string[];
}

// How fiat amounts render their currency: `symbol` disambiguates (CA$, A$, SGD), `narrowSymbol`
// is what locals use (Rp, ₴, zł) but collapses every dollar to `$`. Persisted in the
// user-settings JSONB; the backend Zod enum is built straight off this tuple.
export const CURRENCY_DISPLAY_PREFERENCES = ['symbol', 'narrowSymbol'] as const;
export type CurrencyDisplayPreference = (typeof CURRENCY_DISPLAY_PREFERENCES)[number];

export const COLOR_THEME_PRESETS = [
  'violet',
  'midnight',
  'iris',
  'ink',
  'slate',
  'teal',
  'sunset',
  'ruby',
  'amber',
] as const;
export type ColorThemePreset = (typeof COLOR_THEME_PRESETS)[number];
export const DEFAULT_COLOR_THEME: ColorThemePreset = 'violet';
export const COLOR_THEME_IDS = [...COLOR_THEME_PRESETS, 'custom'] as const;
export type ColorThemeId = (typeof COLOR_THEME_IDS)[number];

export const COLOR_THEME_BACKGROUNDS = ['plain', 'warm', 'cool', 'accent'] as const;
export type ColorThemeBackground = (typeof COLOR_THEME_BACKGROUNDS)[number];
export const COLOR_THEME_STRENGTHS = ['subtle', 'medium', 'strong'] as const;
export type ColorThemeStrength = (typeof COLOR_THEME_STRENGTHS)[number];

export const COLOR_THEME_HEX_PATTERN = /^#[0-9a-f]{6}$/i;

export interface CustomColorTheme {
  accent: string;
  /** `null` derives the dark-mode accent from `accent`. */
  darkAccent: string | null;
  background: ColorThemeBackground;
  strength: ColorThemeStrength;
}

// Account-wide; light/dark/system mode stays per device. The backend Zod schema is asserted to
// infer exactly this shape.
export interface ColorThemeSettings {
  light?: ColorThemeId;
  /** Read only while `separateDark` is on; otherwise `light` covers both modes. */
  dark?: ColorThemeId;
  separateDark?: boolean;
  custom?: CustomColorTheme;
}

export const DASHBOARD_GRID_COLS = 12;
export const DASHBOARD_WIDGET_MAX_H = 48;
export const DASHBOARD_DENSITIES = ['tight', 'compact', 'standard'] as const;
export type DashboardDensity = (typeof DASHBOARD_DENSITIES)[number];

/** `widgetId` names the widget type and `id` the instance; a missing `id` becomes `widgetId`, or `widgetId-2`, `-3`… once taken. */
export const assignDashboardWidgetIds = <T extends { widgetId: string; id?: string }>({
  widgets,
}: {
  widgets: T[];
}): (T & { id: string })[] => {
  const taken = new Set(widgets.flatMap((widget) => (widget.id ? [widget.id] : [])));
  return widgets.map((widget) => {
    if (widget.id) return widget as T & { id: string };
    let id = widget.widgetId;
    for (let n = 2; taken.has(id); n++) id = `${widget.widgetId}-${n}`;
    taken.add(id);
    return { ...widget, id };
  });
};
