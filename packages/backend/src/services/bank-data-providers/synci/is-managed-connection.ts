import { BANK_PROVIDER_TYPE } from '@bt/shared/types';
import type BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { Op } from 'sequelize';

import type { SynciMetadata } from './types';

/**
 * Kept out of `managed-connection.service`: the sync code imports this, and that file imports the
 * sync code through auth.
 */
export const isManagedConnection = ({
  connection,
}: {
  connection: Pick<BankDataProviderConnections, 'providerType' | 'metadata'>;
}): boolean =>
  connection.providerType === BANK_PROVIDER_TYPE.SYNCI &&
  (connection.metadata as SynciMetadata | null)?.managed === true;

/** Containment, because `metadata: { managed: true }` casts to boolean and one odd restored value fails the whole query. */
export const MANAGED_CONNECTIONS_WHERE = {
  providerType: BANK_PROVIDER_TYPE.SYNCI,
  metadata: { [Op.contains]: { managed: true } },
};
