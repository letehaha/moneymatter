export interface SettingsSearchContext {
  isSelfHost: boolean;
  isBankLinkingDisabled: boolean;
}

/**
 * One searchable setting. `id` is the `setting-id` of the row (or section) it opens, so the page
 * can scroll to and highlight it. Keys must live in an i18n chunk the settings route loads.
 */
export interface SettingsSearchEntry {
  id: string;
  /** `name` of the page in `SETTINGS_PAGES`. */
  page: string;
  /** Tab route when the row lives on a tab; the page route otherwise. */
  routeName?: string;
  /** Breadcrumb segment for that tab. */
  tabLabelKey?: string;
  labelKey: string;
  /** The entry is a tab: it opens the tab route with no row to highlight. */
  isTab?: boolean;
  /** A function when the row picks its description by context. */
  descriptionKey?: string | ((context: SettingsSearchContext) => string);
  /** Mirror of the row's render guard, so search never links to a row that is not there. */
  isVisible?: (context: SettingsSearchContext) => boolean;
}
