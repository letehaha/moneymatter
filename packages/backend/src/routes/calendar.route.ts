import getBalanceForecast from '@controllers/calendar/get-balance-forecast';
import { authenticateSession } from '@middlewares/better-auth';
import { Router } from 'express';

const router = Router({});

router.use(authenticateSession);

router.get('/balance-forecast', getBalanceForecast);

export default router;
