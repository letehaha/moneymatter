import {
  createAccount,
  deleteAccount,
  getAccountById,
  getAccounts,
  updateAccount,
} from '@controllers/accounts.controller';
import getAssetLinkedTotals from '@controllers/accounts/asset-linked-totals';
import balanceAdjustment from '@controllers/accounts/balance-adjustment';
import linkAccountToBankConnection from '@controllers/accounts/link-to-bank-connection';
import rebuildBalanceHistory from '@controllers/accounts/rebuild-balance-history';
import getAccountTransactionCount from '@controllers/accounts/transaction-count';
import unlinkAccountFromBankConnection from '@controllers/accounts/unlink-from-bunk-connection';
import getUnlinkPreview from '@controllers/accounts/unlink-preview';
import getLowBalanceForecast from '@controllers/calendar/get-low-balance-forecast';
import { attachPsuContext } from '@middlewares/attach-psu-context';
import { authenticateSession } from '@middlewares/better-auth';
import { checkBaseCurrencyLock } from '@middlewares/check-base-currency-lock';
import { Router } from 'express';

const router = Router({});

router.use(authenticateSession);

router.get('/', getAccounts);
router.get('/low-balance-forecast', getLowBalanceForecast);
router.get('/:id', getAccountById);
router.get('/:id/transaction-count', getAccountTransactionCount);
router.get('/:id/linked-totals', getAssetLinkedTotals);
router.get('/:id/unlink-preview', getUnlinkPreview);
router.post('/', checkBaseCurrencyLock, createAccount);
router.put('/:id', checkBaseCurrencyLock, updateAccount);
router.delete('/:id', checkBaseCurrencyLock, deleteAccount);
router.post('/:id/unlink', checkBaseCurrencyLock, unlinkAccountFromBankConnection);
router.post('/:id/link', checkBaseCurrencyLock, attachPsuContext, linkAccountToBankConnection);
router.post('/:id/balance-adjustment', checkBaseCurrencyLock, balanceAdjustment);
router.post('/:id/rebuild-balance-history', checkBaseCurrencyLock, rebuildBalanceHistory);

export default router;
