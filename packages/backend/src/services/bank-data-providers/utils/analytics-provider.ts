import { BANK_PROVIDER_ANALYTICS_NAME, BANK_PROVIDER_TYPE, type BankAnalyticsProvider } from '@bt/shared/types';
import type BankDataProviderConnections from '@models/bank-data-provider-connections.model';

import { isManagedConnection } from '../synci/is-managed-connection';

export const getAnalyticsProvider = ({
  connection,
}: {
  connection: Pick<BankDataProviderConnections, 'providerType' | 'metadata'>;
}): BankAnalyticsProvider =>
  isManagedConnection({ connection })
    ? 'synci_managed'
    : BANK_PROVIDER_ANALYTICS_NAME[connection.providerType as BANK_PROVIDER_TYPE];
