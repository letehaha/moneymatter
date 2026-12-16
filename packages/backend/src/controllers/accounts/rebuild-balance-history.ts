import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { serializeAccount } from '@root/serializers';
import { rebuildBalanceHistory } from '@services/accounts/rebuild-balance-history';
import z from 'zod';

export default createController(
  z.object({
    params: z.object({
      id: recordId(),
    }),
  }),
  async ({ user, params }) => {
    const account = await rebuildBalanceHistory({ accountId: params.id, userId: user.id });

    return { data: serializeAccount(account) };
  },
);
