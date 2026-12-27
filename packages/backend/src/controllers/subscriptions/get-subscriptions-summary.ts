import { SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { booleanQuery } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import * as subscriptionsService from '@services/subscriptions';
import { INCOME_LOOKBACK_MONTHS_OPTIONS } from '@services/subscriptions/get-subscriptions-summary';
import { z } from 'zod';

const schema = z.object({
  query: z.object({
    type: z.enum(Object.values(SUBSCRIPTION_TYPES) as [SUBSCRIPTION_TYPES, ...SUBSCRIPTION_TYPES[]]).optional(),
    lookbackMonths: z.coerce
      .number()
      .int()
      .refine((v) => (INCOME_LOOKBACK_MONTHS_OPTIONS as readonly number[]).includes(v), {
        message: `lookbackMonths must be one of ${INCOME_LOOKBACK_MONTHS_OPTIONS.join(', ')}`,
      })
      .optional(),
    includeLoans: booleanQuery().optional(),
  }),
});

export default createController(schema, async ({ user, query, req }) => {
  const summary = await subscriptionsService.getSubscriptionsSummary({
    userId: user.id,
    type: query.type,
    lookbackMonths: query.lookbackMonths as (typeof INCOME_LOOKBACK_MONTHS_OPTIONS)[number] | undefined,
    includeLoans: query.includeLoans,
    timezone: await requestTimezone({ req }),
  });

  return { data: summary };
});
