import { dateBound, recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import { movePeriod } from '@services/subscriptions/move-period';
import { z } from 'zod';

const schema = z.object({
  params: z.object({
    id: recordId(),
    periodId: recordId(),
  }),
  body: z.object({ dueDate: dateBound() }),
});

export default createController(schema, async ({ user, params, body, req }) => {
  const period = await movePeriod({
    userId: user.id,
    subscriptionId: params.id,
    periodId: params.periodId,
    dueDate: body.dueDate,
    timezone: await requestTimezone({ req }),
  });

  return { data: period };
});
