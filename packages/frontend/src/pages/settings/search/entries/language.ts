import type { SettingsSearchEntry } from '../types';

export const LANGUAGE_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'language',
    page: 'language',
    labelKey: 'settings.language.title',
    descriptionKey: 'settings.language.description',
  },
  {
    id: 'timezone',
    page: 'language',
    labelKey: 'settings.general.timezone.label',
    descriptionKey: 'settings.general.timezone.description',
  },
];
