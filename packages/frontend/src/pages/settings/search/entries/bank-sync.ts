import type { SettingsSearchEntry } from '../types';

export const BANK_SYNC_ENTRIES: SettingsSearchEntry[] = [
  {
    id: 'manual-transfer-matching',
    page: 'bank-sync',
    labelKey: 'settings.general.manualTransferMatching.label',
    descriptionKey: 'settings.general.manualTransferMatching.description',
  },
  {
    id: 'pending-bank-transactions',
    page: 'bank-sync',
    labelKey: 'settings.general.pendingBankTransactions.label',
    descriptionKey: ({ isSelfHost }) =>
      isSelfHost
        ? 'settings.general.pendingBankTransactions.descriptionSelfHost'
        : 'settings.general.pendingBankTransactions.description',
  },
  {
    id: 'bank-sync-schedule',
    page: 'bank-sync',
    labelKey: 'settings.general.bankSyncSchedule.label',
    descriptionKey: 'settings.general.bankSyncSchedule.description',
  },
];
