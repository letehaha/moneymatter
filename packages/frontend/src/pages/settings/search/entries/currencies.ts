import type { SettingsSearchEntry } from '../types';

const page = 'currencies';

export const CURRENCIES_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'add-currency',
    page,
    labelKey: 'settings.currencies.addNew.sectionLabel',
  },
  {
    id: 'add-custom-currency',
    page,
    labelKey: 'settings.currencies.custom.addButton',
    descriptionKey: 'settings.currencies.custom.createDescription',
  },
];
