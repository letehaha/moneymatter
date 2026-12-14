import { dateRange, recordId, withDateOrder } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { getAssetLinkedTotals } from '@services/accounts/get-asset-linked-totals';
import { z } from 'zod';

const schema = z.object({
  params: z.object({ id: recordId() }),
  query: withDateOrder(z.object({ ...dateRange({ precision: 'datetime' }) })).optional(),
});

export default createController(schema, async ({ user, params, query }) => ({
  data: await getAssetLinkedTotals({ userId: user.id, accountId: params.id, from: query?.from, to: query?.to }),
}));
