import type { SettingsSearchEntry } from '../types';

const page = 'backup';

export const BACKUP_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'download-backup',
    page,
    labelKey: 'settings.security.backup.download.title',
    descriptionKey: 'settings.security.backup.download.description',
  },
  {
    id: 'restore-backup',
    page,
    labelKey: 'settings.security.backup.restore.title',
    descriptionKey: 'settings.security.backup.restore.description',
  },
  {
    id: 'automatic-backups',
    page,
    labelKey: 'settings.security.backup.automatic.title',
    isVisible: ({ isSelfHost }) => !isSelfHost,
  },
];
