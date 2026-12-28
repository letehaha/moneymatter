import { booleanQuery, dateRange, withDateOrder } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import { getSubscriptionOccurrences } from '@services/subscriptions/recurring-occurrences';
import { z } from 'zod';

const schema = z.object({
  query: withDateOrder(
    z.object({
      ...dateRange({ required: true }),
      excludePlanned: booleanQuery().optional(),
      ignoreExpiredPlans: booleanQuery().optional(),
      includeLoans: booleanQuery().optional(),
    }),
  ),
});

export default createController(schema, async ({ user, query, req }) => ({
  data: await getSubscriptionOccurrences({ userId: user.id, ...query, timezone: await requestTimezone({ req }) }),
}));
