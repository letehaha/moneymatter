import { LINK_RESIDUAL_TARGETS } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { serializeAccount } from '@root/serializers';
import * as accountsService from '@services/accounts.service';
import z from 'zod';

export default createController(
  z.object({
    params: z.object({
      id: recordId(),
    }),
    body: z
      .object({
        residualTarget: z.enum(LINK_RESIDUAL_TARGETS).optional(),
      })
      .optional(),
  }),
  async ({ user, params, body }) => {
    const account = await accountsService.unlinkAccountFromBankConnection({
      accountId: params.id,
      userId: user.id,
      residualTarget: body?.residualTarget,
    });

    return { data: account ? serializeAccount(account) : null };
  },
);
