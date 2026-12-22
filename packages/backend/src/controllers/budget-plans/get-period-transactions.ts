import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { paginationFields } from '@controllers/helpers/pagination';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import { getPeriodTransactions } from '@services/budget-plans/get-period-transactions';
import { MAX_IDS } from '@services/transactions/get-by-ids';
import { z } from 'zod';

const schema = z.object({
  params: z.object({ planId: recordId(), periodId: recordId() }),
  query: z
    .object({
      scope: z.enum(['spent', 'overspent', 'unbudgeted', 'received', 'incoming', 'paid', 'outgoing']),
      categoryId: recordId().optional(),
      limit: z.coerce.number().int().min(1).max(MAX_IDS).default(50),
      offset: paginationFields.offset,
    })
    .refine(({ scope, categoryId }) => (scope === 'unbudgeted') === (categoryId !== undefined), {
      message: 'categoryId is required for the "unbudgeted" scope and not allowed for any other',
      path: ['categoryId'],
    }),
});

export default createController(schema, async ({ user, params, query, req }) => ({
  data: await getPeriodTransactions({
    userId: user.id,
    ...params,
    ...query,
    timezone: await requestTimezone({ req }),
  }),
}));
