import type { SettingsSearchEntry } from '../types';
import { ACCOUNTS_ENTRIES } from './accounts';
import { AI_ENTRIES } from './ai';
import { APPEARANCE_ENTRIES } from './appearance';
import { CATEGORIES_ENTRIES } from './categories';
import { CURRENCIES_ENTRIES } from './currencies';
import { DATA_MANAGEMENT_ENTRIES } from './data-management';
import { GENERAL_ENTRIES } from './general';
import { HOUSEHOLD_ENTRIES } from './household';
import { LANGUAGE_ENTRIES } from './language';
import { PAYEES_ENTRIES } from './payees';
import { PLAN_BILLING_ENTRIES } from './plan-billing';
import { SECURITY_ENTRIES } from './security';
import { TAB_ENTRIES } from './tabs';
import { TAGS_ENTRIES } from './tags';

export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  ...TAB_ENTRIES,
  ...APPEARANCE_ENTRIES,
  ...LANGUAGE_ENTRIES,
  ...GENERAL_ENTRIES,
  ...SECURITY_ENTRIES,
  ...PLAN_BILLING_ENTRIES,
  ...CURRENCIES_ENTRIES,
  ...CATEGORIES_ENTRIES,
  ...TAGS_ENTRIES,
  ...PAYEES_ENTRIES,
  ...ACCOUNTS_ENTRIES,
  ...DATA_MANAGEMENT_ENTRIES,
  ...AI_ENTRIES,
  ...HOUSEHOLD_ENTRIES,
];
