import { ROUTES_NAMES } from '@/routes/constants';

import type { SettingsSearchEntry } from '../types';

const settingsTab = {
  page: 'payees',
  routeName: ROUTES_NAMES.settingsPayeesSettings,
  tabLabelKey: 'payees.tabs.settings',
};

export const PAYEES_ENTRIES: SettingsSearchEntry[] = [
  {
    ...settingsTab,
    id: 'payees-from-description',
    labelKey: 'payees.settings.payeeFromDescription.label',
    descriptionKey: 'payees.settings.payeeFromDescription.description',
  },
  {
    ...settingsTab,
    id: 'payees-promotion-threshold',
    labelKey: 'payees.settings.promotionThreshold.label',
    descriptionKey: 'payees.settings.promotionThreshold.description',
  },
  {
    ...settingsTab,
    id: 'payees-bulk-categorization-mode',
    labelKey: 'payees.settings.bulkCategorizationMode.label',
    descriptionKey: 'payees.settings.bulkCategorizationMode.description',
  },
  {
    ...settingsTab,
    id: 'payees-ignored-names',
    labelKey: 'payees.ignoredNames.title',
    descriptionKey: 'payees.ignoredNames.description',
  },
];
