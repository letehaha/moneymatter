import InvestmentTransaction from '@models/investments/investment-transaction.model';
import { backfillMissingPriceHistory } from '@services/investments/securities-price/backfill-missing-history.service';

import { createScheduledSync } from './lib/create-scheduled-sync';

/** Weekly, because securities whose provider has no older prices are requested again on every run. */
export const priceHistoryBackfillCron = createScheduledSync({
  name: 'price history backfill',
  cronExpression: '20 13 * * 0',
  timeZone: 'UTC',
  scheduleDescription: 'runs every Sunday at 1:20 PM UTC',
  errorCode: 'PRICE_HISTORY_BACKFILL_CRON',
  run: async () => {
    const rows = await InvestmentTransaction.findAll({ attributes: ['securityId'], group: ['securityId'], raw: true });
    const result = await backfillMissingPriceHistory({ securityIds: rows.map(({ securityId }) => securityId) });
    return { tradedSecurities: rows.length, ...result };
  },
});
