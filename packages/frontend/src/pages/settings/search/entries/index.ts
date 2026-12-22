import type { SettingsSearchEntry } from '../types';
import { ACCOUNTS_ENTRIES } from './accounts';
import { AI_ENTRIES } from './ai';
import { APPEARANCE_ENTRIES } from './appearance';
import { BACKUP_ENTRIES } from './backup';
import { BANK_SYNC_ENTRIES } from './bank-sync';
import { CATEGORIES_ENTRIES } from './categories';
import { CURRENCIES_ENTRIES } from './currencies';
import { CUSTOM_INVESTMENTS_ENTRIES } from './custom-investments';
import { DATA_MANAGEMENT_ENTRIES } from './data-management';
import { LANGUAGE_ENTRIES } from './language';
import { NOTIFICATION_ENTRIES } from './notifications';
import { PAYEES_ENTRIES } from './payees';
import { PLAN_BILLING_ENTRIES } from './plan-billing';
import { SECURITY_ENTRIES } from './security';
import { SHARING_ENTRIES } from './sharing';
import { TAB_ENTRIES } from './tabs';
import { TAGS_ENTRIES } from './tags';
import { TRANSACTIONS_ENTRIES } from './transactions';

export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  ...TAB_ENTRIES,
  ...SECURITY_ENTRIES,
  ...NOTIFICATION_ENTRIES,
  ...PLAN_BILLING_ENTRIES,
  ...APPEARANCE_ENTRIES,
  ...LANGUAGE_ENTRIES,
  ...TRANSACTIONS_ENTRIES,
  ...ACCOUNTS_ENTRIES,
  ...CATEGORIES_ENTRIES,
  ...TAGS_ENTRIES,
  ...PAYEES_ENTRIES,
  ...CURRENCIES_ENTRIES,
  ...CUSTOM_INVESTMENTS_ENTRIES,
  ...BANK_SYNC_ENTRIES,
  ...AI_ENTRIES,
  ...SHARING_ENTRIES,
  ...DATA_MANAGEMENT_ENTRIES,
  ...BACKUP_ENTRIES,
];
