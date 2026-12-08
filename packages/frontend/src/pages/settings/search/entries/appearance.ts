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
    id: 'sidebar-sections',
    page,
    labelKey: 'settings.appearance.sidebar.title',
    descriptionKey: 'settings.appearance.sidebar.description',
  },
  {
    id: 'sidebar-section-portfolios',
    page,
    labelKey: 'sidebar.accountsView.portfolios',
    descriptionKey: 'settings.appearance.sidebar.description',
  },
  {
    id: 'sidebar-section-ventures',
    page,
    labelKey: 'sidebar.accountsView.ventures',
    descriptionKey: 'settings.appearance.sidebar.description',
  },
  {
    id: 'sidebar-section-vehicles',
    page,
    labelKey: 'sidebar.accountsView.cars',
    descriptionKey: 'settings.appearance.sidebar.description',
  },
  {
    id: 'sidebar-section-assets',
    page,
    labelKey: 'sidebar.accountsView.assets',
    descriptionKey: 'settings.appearance.sidebar.description',
  },
  {
    id: 'sidebar-section-loans',
    page,
    labelKey: 'sidebar.accountsView.loans',
    descriptionKey: 'settings.appearance.sidebar.description',
  },
  {
    id: 'sidebar-navigation',
    page,
    labelKey: 'settings.appearance.sidebarNav.title',
    descriptionKey: 'settings.appearance.sidebarNav.description',
  },
  {
    id: 'sidebar-nav-loans',
    page,
    labelKey: 'navigation.loans',
    descriptionKey: 'settings.appearance.sidebarNav.description',
  },
  {
    id: 'sidebar-nav-investments',
    page,
    labelKey: 'navigation.investments',
    descriptionKey: 'settings.appearance.sidebarNav.description',
  },
  {
    id: 'sidebar-nav-venture',
    page,
    labelKey: 'navigation.venture',
    descriptionKey: 'settings.appearance.sidebarNav.description',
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
