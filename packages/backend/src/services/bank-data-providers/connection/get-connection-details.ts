import {
  type ConnectionManagedSync,
  type DeactivationReason,
  type EntityLogoFields,
  hasManagedAccess,
} from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { serializeLogoFields } from '@root/serializers/logo-fields.serializer';

import { bankProviderRegistry } from '../registry';
import { isManagedConnection } from '../synci/is-managed-connection';
import { getManagedRemovalDate, resolveManagedSync } from '../synci/managed-access';
import { markRegained } from '../synci/managed-connection.service';
import { computeConsentValidity } from './consent-validity';

interface GetConnectionDetailsParams {
  connectionId: string;
  userId: number;
}

export interface ConnectionDetailsResponse extends EntityLogoFields {
  id: string;
  providerType: string;
  providerName: string;
  externalUrl: string | null;
  isActive: boolean;
  lastSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
  provider: {
    name: string;
    description: string;
    logoUrl?: string;
    documentationUrl?: string;
    features: {
      supportsWebhooks: boolean;
      supportsRealtime: boolean;
      requiresReauth: boolean;
      supportsManualSync: boolean;
      supportsAutoSync: boolean;
      defaultSyncInterval?: number;
      minSyncInterval?: number;
    };
  };
  accounts: Array<{
    id: string;
    name: string;
    externalId: string;
    currentBalance: number;
    currencyCode: string;
    type: string;
    // Present when the provider reported no currency (ISO "XXX") and the
    // user's base currency was assigned instead.
    currencyFallback: { providerCurrency: string; assignedCurrency: string } | null;
  }>;
  consent?: {
    validFrom: string | null;
    validUntil: string | null;
    daysRemaining: number | null;
    isExpired: boolean;
    isExpiringSoon: boolean; // Less than 7 days remaining
  };
  deactivationReason?: DeactivationReason | null;
  /** Set for a connection made through managed bank sync. */
  managedSync: ConnectionManagedSync | null;
}

export async function getConnectionDetails(params: GetConnectionDetailsParams): Promise<ConnectionDetailsResponse> {
  const { connectionId, userId } = params;

  // Fetch connection with associated accounts
  const connection = await findOrThrowNotFound({
    query: BankDataProviderConnections.findOne({
      where: {
        id: connectionId,
        userId,
      },
      include: [
        {
          model: Accounts,
          as: 'accounts',
          attributes: ['id', 'name', 'externalId', 'currentBalance', 'currencyCode', 'type', 'externalData'],
        },
      ],
    }),
    message: t({ key: 'errors.connectionNotFound' }),
  });

  const managedSync = isManagedConnection({ connection }) ? await resolveManagedSync({ userId }) : null;
  // A user who just paid opens this page before the hourly job resumes the connection.
  if (managedSync && hasManagedAccess(managedSync.access) && getManagedRemovalDate({ connection })) {
    await markRegained({ connectionId, access: managedSync.access });
    await connection.reload();
  }

  // Get provider metadata
  const provider = bankProviderRegistry.get(connection.providerType);

  const providerMetadata = provider.metadata;

  // Consent validity for the expiry banner; absent when metadata carries no consent window
  const consentInfo = computeConsentValidity({ metadata: connection.metadata });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const metadata = connection.metadata as any;

  return {
    id: connection.id,
    providerType: connection.providerType,
    providerName: connection.providerName,
    externalUrl: connection.externalUrl,
    ...serializeLogoFields({ entity: connection }),
    isActive: connection.isActive,
    lastSyncAt: connection.lastSyncAt?.toISOString() || null,
    createdAt: connection.createdAt.toISOString(),
    updatedAt: connection.updatedAt.toISOString(),
    provider: {
      name: providerMetadata.name,
      description: providerMetadata.description,
      logoUrl: providerMetadata.logoUrl,
      documentationUrl: providerMetadata.documentationUrl,
      features: providerMetadata.features,
    },
    accounts: connection.accounts.map((account) => ({
      id: account.id,
      name: account.name,
      externalId: account.externalId,
      currentBalance: account.currentBalance?.toNumber() ?? 0,
      currencyCode: account.currencyCode,
      type: account.type,
      currencyFallback:
        (account.externalData as { currencyFallback?: { providerCurrency: string; assignedCurrency: string } } | null)
          ?.currencyFallback ?? null,
    })),
    consent: consentInfo,
    deactivationReason: metadata?.deactivationReason || null,
    managedSync: managedSync && {
      ...managedSync,
      removesAt: getManagedRemovalDate({ connection })?.toISOString() ?? null,
    },
  };
}
