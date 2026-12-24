import type { SettingsSearchEntry } from '../types';

const page = 'appearance';

export const APPEARANCE_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'appearance-theme',
    page,
    labelKey: 'settings.appearance.theme.title',
    descriptionKey: 'settings.appearance.theme.description',
  },
  {
    id: 'appearance-color-theme',
    page,
    labelKey: 'settings.appearance.colorTheme.title',
    descriptionKey: 'settings.appearance.colorTheme.description',
  },
  {
    id: 'appearance-separate-dark-theme',
    page,
    labelKey: 'settings.appearance.colorTheme.separateDark',
    descriptionKey: 'settings.appearance.colorTheme.separateDarkDescription',
  },
  {
    id: 'sidebar-manage',
    page,
    labelKey: 'sidebar.manage.title',
    descriptionKey: 'settings.appearance.sidebar.manageDescription',
  },
  {
    id: 'sidebar-hide-zero-balances',
    page,
    labelKey: 'sidebar.settings.hideZeroBalances.label',
    descriptionKey: 'sidebar.settings.hideZeroBalances.description',
  },
  {
    id: 'narrow-currency-symbol',
    page,
    labelKey: 'settings.appearance.currency.narrowSymbol',
    descriptionKey: 'settings.appearance.currency.description',
  },
  {
    id: 'payee-logos',
    page,
    labelKey: 'settings.appearance.transactions.payeeLogos',
    descriptionKey: 'settings.appearance.transactions.description',
  },
  {
    id: 'support-button',
    page,
    labelKey: 'settings.appearance.header.supportButton',
    descriptionKey: 'settings.appearance.header.description',
    isVisible: ({ isSelfHost }) => isSelfHost,
  },
  {
    id: 'quick-start',
    page,
    labelKey: 'settings.general.quickStart.label',
    descriptionKey: 'settings.general.quickStart.description',
  },
];
