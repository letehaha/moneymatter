import { createController } from '@controllers/helpers/controller-factory';
import { listSupportedProviders } from '@root/services/bank-data-providers/list-supported-providers.service';
import { getManagedSyncOffer } from '@root/services/bank-data-providers/synci/managed-access';
import { z } from 'zod';

/**
 * GET /api/bank-data-providers
 * List all available bank data providers with their metadata
 */
export const listProviders = createController(z.object({}), async ({ user }) => {
  const [providers, managedSync] = await Promise.all([
    listSupportedProviders({ userId: user.id }),
    getManagedSyncOffer({ userId: user.id }),
  ]);

  return {
    data: { providers, managedSync },
  };
});
