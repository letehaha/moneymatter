import getBalanceForecast from '@controllers/calendar/get-balance-forecast';
import getCalendarEvents from '@controllers/calendar/get-calendar-events';
import { authenticateSession } from '@middlewares/better-auth';
import { Router } from 'express';

const router = Router({});

router.use(authenticateSession);

router.get('/balance-forecast', getBalanceForecast);
router.get('/events', getCalendarEvents);

export default router;
