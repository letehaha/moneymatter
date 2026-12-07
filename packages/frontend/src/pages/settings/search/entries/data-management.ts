import { ROUTES_NAMES } from '@/routes/constants';

import type { SettingsSearchEntry } from '../types';

const page = 'data-management';

const importTab = {
  page,
  routeName: ROUTES_NAMES.settingsDataManagementImport,
  tabLabelKey: 'settings.dataManagement.tabs.import',
};

const importSource = ({ id, i18nId }: { id: string; i18nId: string }): SettingsSearchEntry => ({
  ...importTab,
  id,
  labelKey: `settings.dataManagement.${i18nId}.title`,
  descriptionKey: `settings.dataManagement.${i18nId}.listDescription`,
});

export const DATA_MANAGEMENT_ENTRIES: SettingsSearchEntry[] = [
  importSource({ id: 'import-text-source', i18nId: 'textSource' }),
  importSource({ id: 'import-csv', i18nId: 'csv' }),
  importSource({ id: 'import-ofx', i18nId: 'ofx' }),
  importSource({ id: 'import-ynab', i18nId: 'ynab' }),
  importSource({ id: 'import-budget-bakers-wallet', i18nId: 'budget-bakers-wallet' }),
  importSource({ id: 'import-ms-money', i18nId: 'ms-money' }),
  importSource({ id: 'import-history', i18nId: 'importHistory' }),
  {
    id: 'export-data',
    page,
    routeName: ROUTES_NAMES.settingsDataManagementExport,
    tabLabelKey: 'settings.dataManagement.tabs.export',
    labelKey: 'settings.dataManagement.export.cardTitle',
    descriptionKey: 'settings.dataManagement.export.listDescription',
  },
];
