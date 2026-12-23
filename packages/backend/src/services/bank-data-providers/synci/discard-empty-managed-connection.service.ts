import type { RecordId } from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { NotAllowedError } from '@js/errors';
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { withLock } from '@services/common/lock';

import { disconnectProvider } from '../connection/disconnect-provider';
import { SynciApiClient } from './api-client';
import { isManagedConnection } from './is-managed-connection';
import { createManagedToken, hasConnectedBank, managedConnectLockKey } from './managed-connection.service';

/**
 * Removes a managed connection the user left without connecting a bank. Synci is asked rather than
 * the return URL trusted: a user can connect a bank first and only then press "back".
 */
export const discardEmptyManagedConnection = async ({
  connectionId,
  userId,
  untouchedSince,
}: {
  connectionId: RecordId;
  userId: number;
  /** Keeps a connection whose portal was opened after this. */
  untouchedSince?: Date;
}): Promise<{ removed: boolean }> => {
  const discard = async () => {
    const connection = await findOrThrowNotFound({
      query: BankDataProviderConnections.findOne({ where: { id: connectionId, userId } }),
      message: t({ key: 'errors.connectionNotFound' }),
    });
    if (!isManagedConnection({ connection })) {
      throw new NotAllowedError({ message: t({ key: 'bankDataProviders.providerNotAvailable' }) });
    }

    if (untouchedSince && connection.updatedAt > untouchedSince) return { removed: false };

    const linkedAccounts = await Accounts.count({ where: { userId, bankDataProviderConnectionId: connectionId } });
    if (linkedAccounts > 0) return { removed: false };

    const apiClient = new SynciApiClient(await createManagedToken({ connection }));
    const banks = await apiClient.getConnections();
    if (hasConnectedBank({ banks })) return { removed: false };

    await disconnectProvider({ connectionId, userId });
    logger.info('[Synci Managed] Discarded a connection without a bank', {
      connectionId,
      userId,
      bankStatuses: banks.map(({ status }) => status),
    });
    return { removed: true };
  };
  return withLock(managedConnectLockKey({ userId }), discard, { ttl: 120 })();
};
