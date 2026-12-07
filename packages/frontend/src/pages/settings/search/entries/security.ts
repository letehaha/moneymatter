import { ROUTES_NAMES } from '@/routes/constants';

import type { SettingsSearchEntry } from '../types';

const page = 'security';

const loginMethodsTab = {
  routeName: ROUTES_NAMES.settingsSecurityLoginMethods,
  tabLabelKey: 'settings.security.tabs.loginMethods',
};
const backupTab = {
  routeName: ROUTES_NAMES.settingsSecurityBackup,
  tabLabelKey: 'settings.security.tabs.backup',
};
const dangerZoneTab = {
  routeName: ROUTES_NAMES.settingsSecurityDanger,
  tabLabelKey: 'settings.security.tabs.dangerZone',
};

export const SECURITY_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'login-methods',
    page,
    ...loginMethodsTab,
    labelKey: 'settings.security.loginMethods.title',
    descriptionKey: 'settings.security.loginMethods.description',
  },
  {
    id: 'passkeys',
    page,
    ...loginMethodsTab,
    labelKey: 'settings.security.loginMethods.passkeys.title',
    descriptionKey: 'settings.security.loginMethods.passkeys.addButton',
  },
  {
    id: 'active-sessions',
    page,
    routeName: ROUTES_NAMES.settingsSecuritySessions,
    tabLabelKey: 'settings.security.tabs.activeSessions',
    labelKey: 'settings.security.activeSessions.title',
    descriptionKey: 'settings.security.activeSessions.description',
  },
  {
    id: 'change-password',
    page,
    routeName: ROUTES_NAMES.settingsSecurityPassword,
    tabLabelKey: 'settings.security.tabs.password',
    labelKey: 'settings.security.passwordSection.title',
    descriptionKey: 'settings.security.passwordSection.descriptionChange',
  },
  {
    id: 'download-backup',
    page,
    ...backupTab,
    labelKey: 'settings.security.backup.download.title',
    descriptionKey: 'settings.security.backup.download.description',
  },
  {
    id: 'restore-backup',
    page,
    ...backupTab,
    labelKey: 'settings.security.backup.restore.title',
    descriptionKey: 'settings.security.backup.restore.description',
  },
  {
    id: 'automatic-backups',
    page,
    ...backupTab,
    labelKey: 'settings.security.backup.automatic.title',
    isVisible: ({ isSelfHost }) => !isSelfHost,
  },
  {
    id: 'wipe-data',
    page,
    ...dangerZoneTab,
    labelKey: 'settings.security.wipeData.title',
  },
  {
    id: 'delete-account',
    page,
    ...dangerZoneTab,
    labelKey: 'settings.security.deleteAccount.title',
  },
];
