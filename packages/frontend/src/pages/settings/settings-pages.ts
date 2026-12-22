import { ROUTES_NAMES } from '@/routes/constants';
import {
  ArrowLeftRightIcon,
  BellIcon,
  ChartLineIcon,
  CircleDollarSignIcon,
  CreditCardIcon,
  DatabaseBackupIcon,
  KeyRoundIcon,
  LandmarkIcon,
  LanguagesIcon,
  LayersIcon,
  PaletteIcon,
  ShieldIcon,
  SparklesIcon,
  StoreIcon,
  TagIcon,
  TagsIcon,
  UploadIcon,
  UsersIcon,
} from '@lucide/vue';
import type { Component, InjectionKey, Ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';

export type SettingsGroupKey = 'account' | 'preferences' | 'money' | 'connections' | 'data' | 'admin';

/** Pages hidden unless the user (or the instance) has this capability. */
export type SettingsPageRequirement = 'billing' | 'admin' | 'bankLinking';

export interface SettingsPageDefinition {
  name: string;
  routeName: string;
  labelKey: string;
  icon: Component;
  group: SettingsGroupKey;
  requires?: SettingsPageRequirement;
  badgeSince?: string;
  badgeTtlDays?: number;
}

export const SETTINGS_GROUPS: { key: SettingsGroupKey; labelKey: string }[] = [
  { key: 'account', labelKey: 'settings.navigation.accountGroup' },
  { key: 'preferences', labelKey: 'settings.navigation.preferencesGroup' },
  { key: 'money', labelKey: 'settings.navigation.moneySetupGroup' },
  { key: 'connections', labelKey: 'settings.navigation.connectionsGroup' },
  { key: 'data', labelKey: 'settings.navigation.dataGroup' },
  { key: 'admin', labelKey: 'settings.navigation.adminGroup' },
];

export const SETTINGS_PAGES: SettingsPageDefinition[] = [
  {
    name: 'security',
    routeName: ROUTES_NAMES.settingsSecurity,
    labelKey: 'settings.navigation.security',
    icon: KeyRoundIcon,
    group: 'account',
  },
  {
    name: 'notifications',
    routeName: ROUTES_NAMES.settingsNotifications,
    labelKey: 'settings.navigation.notifications',
    icon: BellIcon,
    group: 'account',
  },
  {
    name: 'plan-billing',
    routeName: ROUTES_NAMES.settingsPlanBilling,
    labelKey: 'settings.navigation.planBilling',
    icon: CreditCardIcon,
    group: 'account',
    requires: 'billing',
  },
  {
    name: 'appearance',
    routeName: ROUTES_NAMES.settingsAppearance,
    labelKey: 'settings.navigation.appearance',
    icon: PaletteIcon,
    group: 'preferences',
  },
  {
    name: 'language',
    routeName: ROUTES_NAMES.settingsLanguage,
    labelKey: 'settings.navigation.language',
    icon: LanguagesIcon,
    group: 'preferences',
  },
  {
    name: 'transactions',
    routeName: ROUTES_NAMES.settingsTransactions,
    labelKey: 'settings.navigation.transactions',
    icon: ArrowLeftRightIcon,
    group: 'preferences',
  },
  {
    name: 'accounts',
    routeName: ROUTES_NAMES.settingsAccounts,
    labelKey: 'settings.navigation.accountsGroups',
    icon: LayersIcon,
    group: 'money',
  },
  {
    name: 'categories',
    routeName: ROUTES_NAMES.settingsCategories,
    labelKey: 'settings.navigation.categories',
    icon: TagsIcon,
    group: 'money',
  },
  {
    name: 'tags',
    routeName: ROUTES_NAMES.settingsTags,
    labelKey: 'settings.navigation.tags',
    icon: TagIcon,
    group: 'money',
  },
  {
    name: 'payees',
    routeName: ROUTES_NAMES.settingsPayees,
    labelKey: 'settings.navigation.payees',
    icon: StoreIcon,
    group: 'money',
  },
  {
    name: 'currencies',
    routeName: ROUTES_NAMES.settingsCurrencies,
    labelKey: 'settings.navigation.currencies',
    icon: CircleDollarSignIcon,
    group: 'money',
  },
  {
    name: 'custom-investments',
    routeName: ROUTES_NAMES.settingsCustomInvestments,
    labelKey: 'settings.navigation.customInvestments',
    icon: ChartLineIcon,
    group: 'money',
  },
  {
    name: 'bank-sync',
    routeName: ROUTES_NAMES.settingsBankSync,
    labelKey: 'settings.navigation.bankSync',
    icon: LandmarkIcon,
    group: 'connections',
    requires: 'bankLinking',
  },
  {
    name: 'ai',
    routeName: ROUTES_NAMES.settingsAi,
    labelKey: 'settings.navigation.ai',
    icon: SparklesIcon,
    group: 'connections',
  },
  {
    name: 'sharing',
    routeName: ROUTES_NAMES.settingsSharing,
    labelKey: 'settings.navigation.sharing',
    icon: UsersIcon,
    group: 'connections',
  },
  {
    name: 'data-management',
    routeName: ROUTES_NAMES.settingsDataManagement,
    labelKey: 'settings.navigation.importData',
    icon: UploadIcon,
    group: 'data',
  },
  {
    name: 'backup',
    routeName: ROUTES_NAMES.settingsBackup,
    labelKey: 'settings.navigation.backup',
    icon: DatabaseBackupIcon,
    group: 'data',
  },
  {
    name: 'admin',
    routeName: ROUTES_NAMES.settingsAdmin,
    labelKey: 'settings.navigation.admin',
    icon: ShieldIcon,
    group: 'admin',
    requires: 'admin',
  },
];

export type SettingsBackLink = { to: RouteLocationRaw; label: string };

/** Set by the settings layout when the nav and the page don't fit side by side. */
export const SETTINGS_BACK_LINK: InjectionKey<Readonly<Ref<SettingsBackLink | null>>> = Symbol('settings-back-link');
