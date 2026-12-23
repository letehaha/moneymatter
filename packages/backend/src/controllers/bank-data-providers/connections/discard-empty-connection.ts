import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { discardEmptyManagedConnection } from '@services/bank-data-providers/synci/discard-empty-managed-connection.service';
import { z } from 'zod';

export default createController(
  z.object({
    params: z.object({
      connectionId: recordId(),
    }),
  }),
  async ({ user, params }) => ({
    data: await discardEmptyManagedConnection({ connectionId: params.connectionId, userId: user.id }),
  }),
);
