import { ROUTES_NAMES } from '@/routes/constants';

import type { SettingsSearchEntry } from '../types';

const tab = (entry: Omit<SettingsSearchEntry, 'isTab'>): SettingsSearchEntry => ({ ...entry, isTab: true });

export const TAB_ENTRIES: SettingsSearchEntry[] = [
  tab({
    id: 'tab-security-login-methods',
    page: 'security',
    routeName: ROUTES_NAMES.settingsSecurityLoginMethods,
    labelKey: 'settings.security.tabs.loginMethods',
  }),
  tab({
    id: 'tab-security-sessions',
    page: 'security',
    routeName: ROUTES_NAMES.settingsSecuritySessions,
    labelKey: 'settings.security.tabs.activeSessions',
  }),
  tab({
    id: 'tab-security-password',
    page: 'security',
    routeName: ROUTES_NAMES.settingsSecurityPassword,
    labelKey: 'settings.security.tabs.password',
  }),
  tab({
    id: 'tab-security-backup',
    page: 'security',
    routeName: ROUTES_NAMES.settingsSecurityBackup,
    labelKey: 'settings.security.tabs.backup',
  }),
  tab({
    id: 'tab-security-danger-zone',
    page: 'security',
    routeName: ROUTES_NAMES.settingsSecurityDanger,
    labelKey: 'settings.security.tabs.dangerZone',
  }),
  tab({
    id: 'tab-ai-features',
    page: 'ai',
    routeName: ROUTES_NAMES.settingsAiFeatures,
    labelKey: 'settings.ai.tabs.features',
  }),
  tab({
    id: 'tab-ai-models',
    page: 'ai',
    routeName: ROUTES_NAMES.settingsAiModels,
    labelKey: 'settings.ai.tabs.models',
  }),
  tab({
    id: 'tab-ai-connected-apps',
    page: 'ai',
    routeName: ROUTES_NAMES.settingsAiConnectedApps,
    labelKey: 'settings.ai.tabs.connectedApps',
  }),
  tab({
    id: 'tab-data-import',
    page: 'data-management',
    routeName: ROUTES_NAMES.settingsDataManagementImport,
    labelKey: 'settings.dataManagement.tabs.import',
  }),
  tab({
    id: 'tab-data-export',
    page: 'data-management',
    routeName: ROUTES_NAMES.settingsDataManagementExport,
    labelKey: 'settings.dataManagement.tabs.export',
  }),
  tab({
    id: 'tab-payees-manage',
    page: 'payees',
    routeName: ROUTES_NAMES.settingsPayeesManage,
    labelKey: 'payees.tabs.manage',
  }),
  tab({
    id: 'tab-payees-settings',
    page: 'payees',
    routeName: ROUTES_NAMES.settingsPayeesSettings,
    labelKey: 'payees.tabs.settings',
  }),
];
