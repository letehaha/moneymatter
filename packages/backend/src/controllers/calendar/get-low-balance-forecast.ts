import { createController } from '@controllers/helpers/controller-factory';
import { requestTimezone } from '@controllers/helpers/request-timezone';
import { getLowBalanceForecast } from '@services/calendar/low-balance-forecast.service';
import { z } from 'zod';

export default createController(z.object({}), async ({ user, req }) => ({
  data: await getLowBalanceForecast({ userId: user.id, timezone: await requestTimezone({ req }) }),
}));
