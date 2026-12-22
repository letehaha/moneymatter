import { DEACTIVATION_REASON, NOTIFICATION_TYPES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { logger } from '@js/utils/logger';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { connection as dbConnection } from '@models/connection';
import { createNotification } from '@services/notifications';
import { getUserSettings } from '@services/user-settings/get-user-settings';

import { disconnectProvider } from '../connection/disconnect-provider';
import { getManagedRemovalDate, resolveManagedSync } from './managed-access';
import { getSynciManagedConfig } from './managed-api-client';
import { MANAGED_CONNECTIONS_WHERE, markRegained } from './managed-connection.service';
import type { SynciMetadata } from './types';

/** The connection is already gone, so a failure here is only logged. */
const notifyTrialRemoved = async ({ userId }: { userId: number }): Promise<void> => {
  try {
    const { locale } = await getUserSettings({ userId });
    await createNotification({
      userId,
      type: NOTIFICATION_TYPES.system,
      title: t({ key: 'bankDataProviders.synci.managedTrialRemoved.title', locale }),
      message: t({ key: 'bankDataProviders.synci.managedTrialRemoved.message', locale }),
    });
  } catch (error) {
    logger.error(
      { message: '[Synci Managed] Failed to notify about a removed trial connection', error: error as Error },
      { userId },
    );
  }
};

/** Atomic jsonb edit: a whole-metadata save() would race the consent date a running sync writes. */
const markLapsed = ({ connectionId }: { connectionId: string }) =>
  dbConnection.sequelize.query(
    `UPDATE "BankDataProviderConnections"
        SET "isActive" = false,
            "metadata" = "metadata" || jsonb_build_object('managedLapsedAt', CAST(:lapsedAt AS text), 'deactivationReason', CAST(:reason AS text)),
            "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = :connectionId`,
    {
      replacements: { connectionId, lapsedAt: new Date().toISOString(), reason: DEACTIVATION_REASON.PLAN_ENDED },
    },
  );

/**
 * Stops managed connections whose plan or trial ended, deletes them at Synci once their grace is over,
 * and resumes the ones that got access back. Marking and deleting never happen in the same run, so a
 * payment landing as a trial ends still saves the banks.
 */
export const runManagedSyncLifecycle = async () => {
  const result = { checked: 0, stopped: 0, resumed: 0, removed: 0, failed: 0 };
  if (!getSynciManagedConfig()) {
    const stranded = await BankDataProviderConnections.count({ where: MANAGED_CONNECTIONS_WHERE });
    if (stranded > 0) {
      logger.error(
        {
          message: '[Synci Managed] Credentials are missing while managed connections exist',
          error: new Error('SYNCI_MANAGED_CLIENT_ID or SYNCI_MANAGED_CLIENT_SECRET is not set'),
        },
        { stranded },
      );
    }
    return result;
  }

  const connections = await BankDataProviderConnections.findAll({
    where: MANAGED_CONNECTIONS_WHERE,
  });

  for (const connection of connections) {
    // A restored connection has no Synci user: nothing syncs and nothing is billed.
    const metadata = connection.metadata as SynciMetadata;
    if (metadata.deactivationReason === DEACTIVATION_REASON.RESTORED) continue;
    result.checked++;
    try {
      const { access } = await resolveManagedSync({ userId: connection.userId });
      const removalDate = getManagedRemovalDate({ connection });

      if (access !== 'denied') {
        const boughtPlan = access === 'plan' && metadata.managedTrial;
        if (removalDate || boughtPlan) await markRegained({ connectionId: connection.id, access });
        if (removalDate) result.resumed++;
      } else if (!removalDate) {
        await markLapsed({ connectionId: connection.id });
        result.stopped++;
      } else if (removalDate.getTime() <= Date.now()) {
        await disconnectProvider({ connectionId: connection.id, userId: connection.userId });
        result.removed++;
        if (metadata.managedTrial) await notifyTrialRemoved({ userId: connection.userId });
      }
    } catch (error) {
      result.failed++;
      logger.error(
        { message: '[Synci Managed] Lifecycle failed for a connection', error: error as Error },
        { connectionId: connection.id, userId: connection.userId },
      );
    }
  }

  return result;
};
