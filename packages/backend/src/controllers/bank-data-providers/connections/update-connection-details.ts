import { BANK_PROVIDER_TYPE } from '@bt/shared/types';
import { externalUrl, recordId } from '@common/lib/zod/custom-types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { logoFieldsShape, logoImageSchema, refineLogoFields } from '@controllers/common/logo-fields.schema';
import { createController } from '@controllers/helpers/controller-factory';
import { t } from '@i18n/index';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { serializeLogoFields } from '@root/serializers/logo-fields.serializer';
import { bankProviderRegistry } from '@services/bank-data-providers';
import { updateConnectionDetails } from '@services/bank-data-providers/connection/update-connection-details';
import { z } from 'zod';

export default createController(
  z.object({
    params: z.object({
      connectionId: recordId(),
    }),
    body: z
      .object({
        providerName: z.string().min(1).max(255).optional(),
        credentials: z.record(z.string(), z.unknown()).optional(),
        externalUrl: externalUrl().nullish(),
        ...logoFieldsShape,
        logoImage: logoImageSchema,
      })
      .superRefine((data, ctx) => refineLogoFields({ data, ctx }))
      .refine((data) => Object.values(data).some((value) => value !== undefined), {
        message: 'At least one of providerName, credentials, externalUrl or a logo field must be provided',
      }),
  }),
  async ({ user, params, body }) => {
    const connection = await findOrThrowNotFound({
      query: BankDataProviderConnections.findOne({
        where: {
          id: params.connectionId,
          userId: user.id,
        },
      }),
      message: t({ key: 'errors.connectionNotFound' }),
    });

    const { credentials, ...details } = body;
    if (Object.values(details).some((value) => value !== undefined)) {
      await updateConnectionDetails({ connectionId: connection.id, userId: user.id, ...details });
      await connection.reload();
    }

    // If credentials are provided, validate and update via the provider
    if (credentials) {
      const provider = bankProviderRegistry.get(connection.providerType as BANK_PROVIDER_TYPE);
      await provider.refreshCredentials(connection.id, credentials);
      await connection.reload();
    }

    return {
      data: {
        connection: {
          id: connection.id,
          providerName: connection.providerName,
          providerType: connection.providerType,
          externalUrl: connection.externalUrl,
          ...serializeLogoFields({ entity: connection }),
          isActive: connection.isActive,
          lastSyncAt: connection.lastSyncAt,
          createdAt: connection.createdAt,
          updatedAt: connection.updatedAt,
        },
      },
    };
  },
);
