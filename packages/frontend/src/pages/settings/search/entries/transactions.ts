import type { SettingsSearchEntry } from '../types';

const page = 'transactions';

export const TRANSACTIONS_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'payday',
    page,
    labelKey: 'settings.general.payday.label',
    descriptionKey: 'settings.general.payday.description',
  },
  {
    id: 'credit-limit',
    page,
    labelKey: 'settings.general.creditLimit.label',
    descriptionKey: 'settings.general.creditLimit.description',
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
    id: 'force-include-scheduled',
    page,
    labelKey: 'settings.general.forceIncludeScheduled.label',
    descriptionKey: 'settings.general.forceIncludeScheduled.description',
  },
  {
    id: 'default-payment-type',
    page,
    labelKey: 'settings.general.defaultPaymentType.label',
    descriptionKey: 'settings.general.defaultPaymentType.description',
  },
  {
    id: 'review',
    page,
    labelKey: 'settings.general.review.label',
    descriptionKey: 'settings.general.review.description',
  },
  {
    id: 'review-uncategorized',
    page,
    labelKey: 'settings.general.review.uncategorized.label',
    descriptionKey: 'settings.general.review.uncategorized.description',
  },
  {
    id: 'review-new-payees',
    page,
    labelKey: 'settings.general.review.newPayees.label',
    descriptionKey: 'settings.general.review.newPayees.description',
  },
  {
    id: 'review-transfers',
    page,
    labelKey: 'settings.general.review.transfers.label',
    descriptionKey: 'settings.general.review.transfers.description',
  },
  {
    id: 'review-asset-payments',
    page,
    labelKey: 'settings.general.review.assetPayments.label',
    descriptionKey: 'settings.general.review.assetPayments.description',
  },
  {
    id: 'review-check-all',
    page,
    labelKey: 'settings.general.review.checkAll.label',
    descriptionKey: 'settings.general.review.checkAll.description',
  },
  {
    id: 'review-check-bank-sync',
    page,
    labelKey: 'settings.general.review.checkBankSync.label',
    descriptionKey: 'settings.general.review.checkAll.description',
  },
  {
    id: 'review-check-imports',
    page,
    labelKey: 'settings.general.review.checkImports.label',
    descriptionKey: 'settings.general.review.checkAll.description',
  },
  {
    id: 'review-check-mcp',
    page,
    labelKey: 'settings.general.review.checkMcp.label',
    descriptionKey: 'settings.general.review.checkAll.description',
  },
  {
    id: 'review-required-tags',
    page,
    labelKey: 'settings.general.review.requiredTags.label',
    descriptionKey: 'settings.general.review.requiredTags.description',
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
];
