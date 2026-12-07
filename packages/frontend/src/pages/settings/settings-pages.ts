import { ROUTES_NAMES } from '@/routes/constants';
import {
  CircleDollarSignIcon,
  CreditCardIcon,
  HomeIcon,
  KeyRoundIcon,
  LanguagesIcon,
  LayersIcon,
  PaletteIcon,
  SettingsIcon,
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

export type SettingsGroupKey = 'personal' | 'workspace';

/** Pages hidden unless the user has this capability. */
export type SettingsPageRequirement = 'billing' | 'admin';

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
  { key: 'personal', labelKey: 'settings.navigation.personalGroup' },
  { key: 'workspace', labelKey: 'settings.navigation.workspaceGroup' },
];

export const SETTINGS_PAGES: SettingsPageDefinition[] = [
  {
    name: 'appearance',
    routeName: ROUTES_NAMES.settingsAppearance,
    labelKey: 'settings.navigation.appearance',
    icon: PaletteIcon,
    group: 'personal',
  },
  {
    name: 'language',
    routeName: ROUTES_NAMES.settingsLanguage,
    labelKey: 'settings.navigation.language',
    icon: LanguagesIcon,
    group: 'personal',
  },
  {
    name: 'general',
    routeName: ROUTES_NAMES.settingsGeneral,
    labelKey: 'settings.navigation.general',
    icon: SettingsIcon,
    group: 'personal',
  },
  {
    name: 'security',
    routeName: ROUTES_NAMES.settingsSecurity,
    labelKey: 'settings.navigation.security',
    icon: KeyRoundIcon,
    group: 'personal',
  },
  {
    name: 'plan-billing',
    routeName: ROUTES_NAMES.settingsPlanBilling,
    labelKey: 'settings.navigation.planBilling',
    icon: CreditCardIcon,
    group: 'personal',
    requires: 'billing',
  },
  {
    name: 'currencies',
    routeName: ROUTES_NAMES.settingsCurrencies,
    labelKey: 'settings.navigation.currencies',
    icon: CircleDollarSignIcon,
    group: 'workspace',
  },
  {
    name: 'categories',
    routeName: ROUTES_NAMES.settingsCategories,
    labelKey: 'settings.navigation.categories',
    icon: TagsIcon,
    group: 'workspace',
  },
  {
    name: 'tags',
    routeName: ROUTES_NAMES.settingsTags,
    labelKey: 'settings.navigation.tags',
    icon: TagIcon,
    group: 'workspace',
  },
  {
    name: 'payees',
    routeName: ROUTES_NAMES.settingsPayees,
    labelKey: 'settings.navigation.payees',
    icon: StoreIcon,
    group: 'workspace',
  },
  {
    name: 'accounts',
    routeName: ROUTES_NAMES.settingsAccounts,
    labelKey: 'settings.navigation.accountsGroups',
    icon: LayersIcon,
    group: 'workspace',
  },
  {
    name: 'data-management',
    routeName: ROUTES_NAMES.settingsDataManagement,
    labelKey: 'settings.navigation.importData',
    icon: UploadIcon,
    group: 'workspace',
  },
  {
    name: 'ai',
    routeName: ROUTES_NAMES.settingsAi,
    labelKey: 'settings.navigation.ai',
    icon: SparklesIcon,
    group: 'workspace',
  },
  {
    name: 'shared-with-me',
    routeName: ROUTES_NAMES.settingsSharedWithMe,
    labelKey: 'settings.navigation.sharedWithMe',
    icon: UsersIcon,
    group: 'workspace',
  },
  {
    name: 'household',
    routeName: ROUTES_NAMES.settingsHousehold,
    labelKey: 'settings.navigation.household',
    icon: HomeIcon,
    group: 'workspace',
    badgeSince: '2026-05-14',
  },
  {
    name: 'admin',
    routeName: ROUTES_NAMES.settingsAdmin,
    labelKey: 'settings.navigation.admin',
    icon: ShieldIcon,
    group: 'workspace',
    requires: 'admin',
  },
];

export type SettingsBackLink = { to: RouteLocationRaw; label: string };

/** Set by the settings layout when the nav and the page don't fit side by side. */
export const SETTINGS_BACK_LINK: InjectionKey<Readonly<Ref<SettingsBackLink | null>>> = Symbol('settings-back-link');
