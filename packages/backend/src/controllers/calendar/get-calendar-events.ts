import { MAX_CALENDAR_EVENTS_RANGE_DAYS } from '@bt/shared/types';
import { dateRange, withDateOrder } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import { addUtcDays } from '@services/budget-plans/date-ranges';
import { getCalendarEvents } from '@services/calendar/calendar-events.service';
import { z } from 'zod';

const schema = z.object({
  query: withDateOrder(z.object({ ...dateRange({ required: true }) })).refine(
    ({ from, to }) => to <= addUtcDays({ date: from, days: MAX_CALENDAR_EVENTS_RANGE_DAYS - 1 }),
    { message: `The range must not exceed ${MAX_CALENDAR_EVENTS_RANGE_DAYS} days`, path: ['to'] },
  ),
});

export default createController(schema, async ({ user, query, req }) => ({
  data: await getCalendarEvents({ userId: user.id, ...query, timezone: await requestTimezone({ req }) }),
}));
