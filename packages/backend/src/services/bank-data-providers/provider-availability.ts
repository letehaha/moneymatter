import { BANK_PROVIDER_TYPE } from '@bt/shared/types';
import { isSelfHost } from '@config/is-self-host';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';

import { getPlaidConfig } from './plaid/api-client';

/**
 * `DISABLE_BANK_LINKING=true` closes every provider to new connections; existing ones keep syncing.
 * Enable Banking is closed to new cloud users. Self-hosted instances keep it, and so do
 * cloud users who already hold an Enable Banking connection or are listed by id in
 * `ENABLE_BANKING_ALLOWED_USER_IDS` (comma-separated).
 */
export const isProviderAvailableForUser = async ({
  userId,
  providerType,
}: {
  userId: number;
  providerType: BANK_PROVIDER_TYPE;
}): Promise<boolean> => {
  if (process.env.DISABLE_BANK_LINKING === 'true') return false;
  if (providerType === BANK_PROVIDER_TYPE.PLAID) return getPlaidConfig() !== null;
  if (providerType !== BANK_PROVIDER_TYPE.ENABLE_BANKING || isSelfHost()) return true;

  const allowedUserIds = (process.env.ENABLE_BANKING_ALLOWED_USER_IDS ?? '').split(',').map((id) => id.trim());
  if (allowedUserIds.includes(String(userId))) return true;

  return (await BankDataProviderConnections.count({ where: { userId, providerType } })) > 0;
};
