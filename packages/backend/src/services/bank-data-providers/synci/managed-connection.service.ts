import {
  BANK_PROVIDER_TYPE,
  DEACTIVATION_REASON,
  FEATURES,
  MANAGED_SYNC_BANK_LIMIT,
  type ManagedSyncAccess,
} from '@bt/shared/types';
import { requestContext } from '@common/request-context';
import { t } from '@i18n/index';
import {
  ConflictError,
  ForbiddenError,
  NotAllowedError,
  PlanRequiredError,
  ServiceUnavailableError,
  ValidationError,
} from '@js/errors';
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { connection as dbConnection } from '@models/connection';
import { FRONTEND_BASE_URL } from '@root/config';
import { unlinkAccountFromBankConnection } from '@services/accounts/unlink-from-bank-connection';
import { withLock } from '@services/common/lock';
import { withTransaction } from '@services/common/with-transaction';
import { markTrialStarted } from '@services/entitlements/feature-trial.service';
import { getEmailForUser } from '@services/sharing/find-user-by-email.service';
import { Op } from 'sequelize';
import { z } from 'zod';

import { encryptCredentials } from '../utils/credential-encryption';
import { getManagedSyncOffer, resolveManagedSync } from './managed-access';
import {
  type SynciManagedApiClient,
  SynciManagedApiError,
  isManagedUserMissing,
  requireSynciManagedClient,
} from './managed-api-client';
import type { SynciMetadata } from './types';

const managedConnectSchema = z.strictObject({ managed: z.literal(true) });
const managedCredentialsSchema = z.object({ managedUserId: z.string().min(1) });

export const wantsManagedConnect = ({
  providerType,
  credentials,
}: {
  providerType: BANK_PROVIDER_TYPE;
  credentials: Record<string, unknown>;
}): boolean => providerType === BANK_PROVIDER_TYPE.SYNCI && 'managed' in credentials;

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

/** One user has at most one: their single Synci user holds every bank. */
const findManagedConnection = ({ userId }: { userId: number }) =>
  BankDataProviderConnections.findOne({ where: { ...MANAGED_CONNECTIONS_WHERE, userId } });

/** Null after a backup restore, which blanks the credentials. */
const getManagedUserId = ({ connection }: { connection: BankDataProviderConnections }): string | null =>
  managedCredentialsSchema.safeParse(connection.getDecryptedCredentials()).data?.managedUserId ?? null;

const planRequired = () => new PlanRequiredError({ message: t({ key: 'bankDataProviders.synci.managedPlanEnded' }) });
const reconnectRequired = () => new ForbiddenError({ message: t({ key: 'bankDataProviders.synci.managedReconnect' }) });

const registrationConflict = ({ userId, reason }: { userId: number; reason: string }) => {
  logger.error(
    { message: '[Synci Managed] Registration conflict', error: new Error(`Registration conflict: ${reason}`) },
    { userId },
  );
  return new ConflictError({ message: t({ key: 'bankDataProviders.synci.managedEmailConflict' }) });
};

/**
 * Finds or registers the Synci user behind our user. An email mismatch or an email held by another
 * registration is refused: adopting that Synci user would hand over someone else's banks.
 */
const registerManagedUser = async ({
  client,
  userId,
}: {
  client: SynciManagedApiClient;
  userId: number;
}): Promise<string> => {
  const externalUserId = String(userId);
  const email = await getEmailForUser({ userId });
  if (!email) throw registrationConflict({ userId, reason: 'user has no email' });

  const existing = await client.findUser({ externalUserId });
  if (existing) {
    if (existing.email.toLowerCase() !== email.toLowerCase()) {
      throw registrationConflict({ userId, reason: 'external id registered with another email' });
    }
    return existing.user_id;
  }

  try {
    return await client.createUser({ externalUserId, email });
  } catch (error) {
    if (!(error instanceof SynciManagedApiError)) throw error;
    throw registrationConflict({ userId, reason: error.code ?? `HTTP ${error.status}` });
  }
};

const requireManagedAccess = async ({ userId }: { userId: number }): Promise<Exclude<ManagedSyncAccess, 'denied'>> => {
  const { access } = await resolveManagedSync({ userId });
  if (access === 'denied') throw planRequired();
  return access;
};

/** Atomic jsonb edit: a whole-metadata save() would race the consent date a running sync writes. */
export const markRegained = ({ connectionId, access }: { connectionId: string; access: ManagedSyncAccess }) =>
  dbConnection.sequelize.query(
    `UPDATE "BankDataProviderConnections"
        SET "isActive" = true,
            "metadata" = ("metadata" - ARRAY[:dropped]) || '{"deactivationReason": null}'::jsonb,
            "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = :connectionId`,
    {
      replacements: {
        connectionId,
        dropped: access === 'plan' ? ['managedLapsedAt', 'managedTrial'] : ['managedLapsedAt'],
      },
    },
  );

/**
 * A newly registered Synci user gives the same bank accounts new ids, so the linked accounts would fail
 * every sync. Unlinked, they are found by IBAN when the user picks them again.
 */
const adoptNewManagedUser = withTransaction(
  async ({ connection, managedUserId }: { connection: BankDataProviderConnections; managedUserId: string }) => {
    const { id, userId } = connection;
    const linked = await Accounts.findAll({
      where: { userId, bankDataProviderConnectionId: id },
      attributes: ['id'],
      order: [['id', 'ASC']],
    });
    for (const account of linked) await unlinkAccountFromBankConnection({ accountId: account.id, userId });

    connection.setEncryptedCredentials({ managedUserId });
    await connection.save({ fields: ['credentials'] });
  },
);

/** Opens the Synci portal, where the user adds, renews and removes banks. */
const openPortal = async ({ connection }: { connection: BankDataProviderConnections }): Promise<string> => {
  const { userId } = connection;
  const access = await requireManagedAccess({ userId });
  const client = requireSynciManagedClient();
  const createUrl = async ({ managedUserId }: { managedUserId: string }) => {
    await client.setBankLimit({ managedUserId, limit: MANAGED_SYNC_BANK_LIMIT[access === 'plan' ? 'plan' : 'trial'] });
    return client.createPortalUrl({
      managedUserId,
      returnUrl: `${FRONTEND_BASE_URL}/accounts/integrations/${connection.id}?connect=accounts`,
      locale: requestContext.getLocale(),
    });
  };

  // Saved before the portal opens: if that fails, a later disconnect still finds the Synci user to delete.
  const register = async () => {
    const managedUserId = await registerManagedUser({ client, userId });
    await adoptNewManagedUser({ connection, managedUserId });
    return managedUserId;
  };

  const storedUserId = getManagedUserId({ connection });
  let url: string;
  try {
    url = await createUrl({ managedUserId: storedUserId ?? (await register()) });
  } catch (error) {
    if (!isManagedUserMissing(error)) throw error;
    url = await createUrl({ managedUserId: await register() });
  }

  if (!connection.isActive) await markRegained({ connectionId: connection.id, access });
  if (access === 'trial_available') await markTrialStarted({ userId, feature: FEATURES.managed_bank_sync });
  return url;
};

export const connectManagedSynci = async ({
  userId,
  credentials,
}: {
  userId: number;
  credentials: Record<string, unknown>;
}): Promise<{ connectionId: string; authUrl: string; message: string }> => {
  if (!managedConnectSchema.safeParse(credentials).success) {
    throw new ValidationError({ message: t({ key: 'bankDataProviders.synci.invalidCredentialsFormat' }) });
  }
  const offer = await getManagedSyncOffer({ userId });
  if (!offer) throw new NotAllowedError({ message: t({ key: 'bankDataProviders.providerNotAvailable' }) });
  if (offer.access === 'denied') throw planRequired();

  const connect = async () => {
    const connection =
      (await findManagedConnection({ userId })) ??
      (await BankDataProviderConnections.create({
        userId,
        providerType: BANK_PROVIDER_TYPE.SYNCI,
        providerName: t({ key: 'bankDataProviders.synci.managedConnectionName' }),
        credentials: encryptCredentials({
          managedUserId: await registerManagedUser({ client: requireSynciManagedClient(), userId }),
        }),
        metadata: {
          managed: true,
          managedTrial: offer.access === 'plan' ? undefined : true,
          deactivationReason: null,
        } satisfies SynciMetadata,
      }));

    return {
      connectionId: connection.id,
      authUrl: await openPortal({ connection }),
      message: 'Connection created. Please authorize access via the provided URL.',
    };
  };
  // Two parallel connects would each create a row for the same Synci user.
  return withLock(`synci-managed-connect:${userId}`, connect, { ttl: 120 })();
};

export const reauthorizeManagedSynci = async ({
  connection,
}: {
  connection: BankDataProviderConnections;
}): Promise<string> => {
  if (!isManagedConnection({ connection })) {
    throw new NotAllowedError({ message: t({ key: 'bankDataProviders.providerNotAvailable' }) });
  }
  return openPortal({ connection });
};

/** Synci no longer knows this user, so every sync would fail until they reconnect. Kept even if the caller rolls back. */
const markReconnectRequired = ({ connectionId }: { connectionId: string }) =>
  dbConnection.sequelize.query(
    `UPDATE "BankDataProviderConnections"
        SET "isActive" = false,
            "metadata" = "metadata" || jsonb_build_object('deactivationReason', CAST(:reason AS text)),
            "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = :connectionId`,
    { replacements: { connectionId, reason: DEACTIVATION_REASON.AUTH_FAILURE }, transaction: null },
  );

/** A fresh Data API token, minted per use: Synci keeps earlier ones valid, so none is stored. */
export const createManagedToken = async ({
  connection,
}: {
  connection: BankDataProviderConnections;
}): Promise<string> => {
  await requireManagedAccess({ userId: connection.userId });

  const managedUserId = getManagedUserId({ connection });
  if (!managedUserId) throw reconnectRequired();
  try {
    return await requireSynciManagedClient().createToken({ managedUserId });
  } catch (error) {
    if (!isManagedUserMissing(error)) throw error;
    logger.error(
      { message: '[Synci Managed] Synci does not know a connected user', error: error as Error },
      { connectionId: connection.id, userId: connection.userId, managedUserId },
    );
    await markReconnectRequired({ connectionId: connection.id });
    throw reconnectRequired();
  }
};

/** Deletes the Synci user with its banks and data. Throws unless Synci confirms it is gone. */
export const deleteManagedUser = async ({ connection }: { connection: BankDataProviderConnections }): Promise<void> => {
  const managedUserId = getManagedUserId({ connection });
  if (!managedUserId) return;
  try {
    await requireSynciManagedClient().deleteUser({ managedUserId });
  } catch (error) {
    if (!isManagedUserMissing(error)) throw error;
    // Synci answers the same for a user of another Synci app, so credentials of the wrong app show up here.
    logger.warn('[Synci Managed] The Synci user to delete was already gone', {
      connectionId: connection.id,
      userId: connection.userId,
      managedUserId,
    });
  }
};

/**
 * Runs before a user's rows are destroyed: afterwards nothing here points at the Synci user,
 * whose banks would stay connected and billed. A failure aborts so the user can retry.
 * Not a 409: shipped iOS builds read every 409 of the data wipe as "resources are shared".
 */
export const deleteManagedUserBeforeDestroy = async ({ userId }: { userId: number }): Promise<void> => {
  const connection = await findManagedConnection({ userId });
  if (!connection) return;
  try {
    await deleteManagedUser({ connection });
  } catch (error) {
    logger.error(
      { message: '[Synci Managed] Could not delete the Synci user before destroying data', error: error as Error },
      { userId, connectionId: connection.id },
    );
    throw new ServiceUnavailableError({ message: t({ key: 'bankDataProviders.synci.managedCleanupFailed' }) });
  }
};
