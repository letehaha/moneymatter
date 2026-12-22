import { MAX_BALANCE_FORECAST_RANGE_DAYS, MAX_BALANCE_FORECAST_YEARS_AHEAD } from '@bt/shared/types';
import { commaSeparatedRecordIds, dateRange, withDateOrder } from '@common/lib/zod/custom-types';
import { toUtcDateString } from '@common/utils/date';
import { createController } from '@controllers/helpers/controller-factory';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import { addUtcDays } from '@services/budget-plans/date-ranges';
import { getBalanceForecast } from '@services/calendar/balance-forecast.service';
import { addYears } from 'date-fns';
import { z } from 'zod';

const schema = z.object({
  query: withDateOrder(z.object({ ...dateRange({ required: true }), accountIds: commaSeparatedRecordIds.optional() }))
    .refine(({ from, to }) => to <= addUtcDays({ date: from, days: MAX_BALANCE_FORECAST_RANGE_DAYS - 1 }), {
      message: `The range must not exceed ${MAX_BALANCE_FORECAST_RANGE_DAYS} days`,
      path: ['to'],
    })
    .refine(({ to }) => to <= toUtcDateString(addYears(new Date(), MAX_BALANCE_FORECAST_YEARS_AHEAD)), {
      message: `\`to\` must be within ${MAX_BALANCE_FORECAST_YEARS_AHEAD} years from today`,
      path: ['to'],
    }),
});

export default createController(schema, async ({ user, query, req }) => ({
  data: await getBalanceForecast({ userId: user.id, ...query, timezone: await requestTimezone({ req }) }),
}));
