import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { getUnlinkPreview } from '@services/accounts/unlink-from-bank-connection';
import z from 'zod';

export default createController(
  z.object({
    params: z.object({
      id: recordId(),
    }),
  }),
  async ({ user, params }) => ({ data: await getUnlinkPreview({ accountId: params.id, userId: user.id }) }),
);
