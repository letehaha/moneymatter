import type { SettingsSearchEntry } from '../types';

const page = 'general';

export const GENERAL_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'payday',
    page,
    labelKey: 'settings.general.payday.label',
    descriptionKey: 'settings.general.payday.description',
  },
  {
    id: 'timezone',
    page,
    labelKey: 'settings.general.timezone.label',
    descriptionKey: 'settings.general.timezone.description',
  },
  {
    id: 'credit-limit',
    page,
    labelKey: 'settings.general.creditLimit.label',
    descriptionKey: 'settings.general.creditLimit.description',
  },
  {
    id: 'manual-transfer-matching',
    page,
    labelKey: 'settings.general.manualTransferMatching.label',
    descriptionKey: 'settings.general.manualTransferMatching.description',
    isVisible: ({ isBankLinkingDisabled }) => !isBankLinkingDisabled,
  },
  {
    id: 'pending-bank-transactions',
    page,
    labelKey: 'settings.general.pendingBankTransactions.label',
    descriptionKey: ({ isSelfHost }) =>
      isSelfHost
        ? 'settings.general.pendingBankTransactions.descriptionSelfHost'
        : 'settings.general.pendingBankTransactions.description',
    isVisible: ({ isBankLinkingDisabled }) => !isBankLinkingDisabled,
  },
  {
    id: 'bank-sync-schedule',
    page,
    labelKey: 'settings.general.bankSyncSchedule.label',
    descriptionKey: 'settings.general.bankSyncSchedule.description',
    isVisible: ({ isBankLinkingDisabled }) => !isBankLinkingDisabled,
  },
  {
    id: 'savings-categories',
    page,
    labelKey: 'settings.general.savingsCategories.label',
    descriptionKey: 'settings.general.savingsCategories.description',
  },
  {
    id: 'tax-categories',
    page,
    labelKey: 'settings.general.taxCategories.label',
    descriptionKey: 'settings.general.taxCategories.description',
  },
  {
    id: 'income-categories',
    page,
    labelKey: 'settings.general.incomeCategories.label',
    descriptionKey: 'settings.general.incomeCategories.description',
  },
  {
    id: 'filter-categories-by-type',
    page,
    labelKey: 'settings.general.filterCategoriesByType.label',
    descriptionKey: 'settings.general.filterCategoriesByType.description',
  },
  {
    id: 'show-upcoming-transactions',
    page,
    labelKey: 'settings.general.showUpcomingTransactions.label',
    descriptionKey: 'settings.general.showUpcomingTransactions.description',
  },
  {
    id: 'default-payment-type',
    page,
    labelKey: 'settings.general.defaultPaymentType.label',
    descriptionKey: 'settings.general.defaultPaymentType.description',
  },
  {
    id: 'transaction-fields',
    page,
    labelKey: 'settings.general.transactionFields.label',
    descriptionKey: 'settings.general.transactionFields.description',
  },
  {
    id: 'map-picker',
    page,
    labelKey: 'settings.general.transactionFields.mapPicker.label',
    descriptionKey: 'settings.general.transactionFields.mapPicker.description',
  },
  {
    id: 'default-account',
    page,
    labelKey: 'settings.general.accountDropdowns.defaultAccount.label',
    descriptionKey: 'settings.general.accountDropdowns.defaultAccount.description',
  },
  {
    id: 'show-archived-accounts',
    page,
    labelKey: 'settings.general.accountDropdowns.showArchived.label',
    descriptionKey: 'settings.general.accountDropdowns.showArchived.description',
  },
  {
    id: 'ios-add-expense',
    page,
    labelKey: 'settings.general.iosAddExpense.label',
    descriptionKey: 'settings.general.iosAddExpense.description',
  },
  {
    id: 'ios-show-bank-accounts',
    page,
    labelKey: 'settings.general.iosAddExpense.showBankAccounts.label',
    descriptionKey: 'settings.general.iosAddExpense.showBankAccounts.description',
  },
  {
    id: 'ios-hidden-categories',
    page,
    labelKey: 'settings.general.iosAddExpense.hiddenCategories.label',
    descriptionKey: 'settings.general.iosAddExpense.hiddenCategories.description',
  },
  {
    id: 'quick-start',
    page,
    labelKey: 'settings.general.quickStart.label',
    descriptionKey: 'settings.general.quickStart.description',
  },
  {
    id: 'notifications-watchlistAlerts',
    page,
    labelKey: 'settings.notifications.categories.watchlistAlerts.label',
    descriptionKey: 'settings.notifications.categories.watchlistAlerts.description',
  },
  {
    id: 'unrealized-loss-alert',
    page,
    labelKey: 'settings.general.unrealizedLossAlert.label',
    descriptionKey: 'settings.general.unrealizedLossAlert.description',
  },
  {
    id: 'notifications-subscriptionReminders',
    page,
    labelKey: 'settings.notifications.categories.subscriptionReminders.label',
    descriptionKey: 'settings.notifications.categories.subscriptionReminders.description',
  },
  {
    id: 'notifications-invitations',
    page,
    labelKey: 'settings.notifications.categories.invitations.label',
    descriptionKey: 'settings.notifications.categories.invitations.description',
  },
];
