import type { BankAnalyticsProvider } from '@bt/shared/types';

import { trackEvent } from '../index';

/**
 * Track bank connection completion.
 */
export function trackBankConnected({
  userId,
  provider,
  accountsCount,
  sessionId,
}: {
  userId: string | number;
  provider: BankAnalyticsProvider;
  accountsCount: number;
  sessionId?: string | null;
}): void {
  trackEvent({
    userId,
    event: 'bank_connected',
    properties: {
      provider,
      accounts_count: accountsCount,
    },
    sessionId,
  });
}

/**
 * Track the first synced data of a bank-created account. Monobank loads history in batches, so for it this is
 * the first batch. An existing account linked to a bank never sends it.
 */
export function trackBankFirstSyncCompleted({
  userId,
  provider,
}: {
  userId: string | number;
  provider: BankAnalyticsProvider;
}): void {
  trackEvent({
    userId,
    event: 'bank_first_sync_completed',
    properties: { provider },
  });
}
