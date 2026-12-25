import { dismissReview, listReviewEntries, reviewSummary, saveReview } from '@controllers/review';
import { authenticateSession } from '@middlewares/better-auth';
import { checkBaseCurrencyLock } from '@middlewares/check-base-currency-lock';
import { Router } from 'express';

const router = Router({});

router.use(authenticateSession);

router.get('/', listReviewEntries);
router.get('/summary', reviewSummary);
router.post('/dismiss', dismissReview);
router.post('/save', checkBaseCurrencyLock, saveReview);

export default router;
