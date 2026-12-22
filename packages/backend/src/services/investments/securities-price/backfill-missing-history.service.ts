import { ASSET_CLASS } from '@bt/shared/types/investments';
import { toUtcDateString } from '@common/utils/date';
import { logger } from '@js/utils';
import { connection } from '@models/connection';
import { subYears } from 'date-fns';
import { QueryTypes } from 'sequelize';

import { CRYPTO_BACKFILL_YEARS, STOCK_BACKFILL_YEARS, syncHistoricalPrices } from './historical-sync.service';

/** Weekends and long holidays leave a few days without a close. */
const MAX_DAYS_WITHOUT_CLOSE = 7;

/**
 * Securities with no stored close, or with a hole in their closes since the first trade. Trades older
 * than the backfill window count from its start, since no sync reaches further back.
 */
const findSecuritiesMissingHistory = async ({ securityIds }: { securityIds: string[] }): Promise<string[]> => {
  if (!securityIds.length) return [];

  const now = new Date();
  const rows = (await connection.sequelize.query(
    `
    SELECT s."id"
      FROM "Securities" s
     CROSS JOIN LATERAL (
        -- GREATEST skips NULL, so a security that was never traded counts from the window start.
        SELECT GREATEST(
                 (MIN("date") AT TIME ZONE 'UTC')::date,
                 CASE WHEN s."assetClass" = :crypto THEN :cryptoWindowStart::date ELSE :stockWindowStart::date END
               ) AS "day"
          FROM "InvestmentTransactions"
         WHERE "securityId" = s."id"
      ) start
     WHERE s."id" IN (:securityIds)
       AND s."ownerUserId" IS NULL
       AND (
         NOT EXISTS (SELECT 1 FROM "SecurityDailyCloses" WHERE "securityId" = s."id")
         OR EXISTS (
           SELECT 1
             FROM (
               SELECT "day", LAG("day", 1, start."day") OVER (ORDER BY "day") AS "previousDay"
                 FROM "SecurityDailyCloses"
                WHERE "securityId" = s."id" AND "day" >= start."day"
             ) close
            WHERE close."day" > close."previousDay" + :maxDaysWithoutClose::int
         )
       )
    `,
    {
      type: QueryTypes.SELECT,
      replacements: {
        securityIds,
        crypto: ASSET_CLASS.crypto,
        cryptoWindowStart: toUtcDateString(subYears(now, CRYPTO_BACKFILL_YEARS)),
        stockWindowStart: toUtcDateString(subYears(now, STOCK_BACKFILL_YEARS)),
        maxDaysWithoutClose: MAX_DAYS_WITHOUT_CLOSE,
      },
    },
  )) as { id: string }[];

  return rows.map(({ id }) => id);
};

/**
 * A failed security doesn't stop the rest. Call it outside a transaction. Syncs one security at a
 * time: each sync holds a DB connection while it waits for the provider.
 */
export const backfillMissingPriceHistory = async ({
  securityIds,
}: {
  securityIds: string[];
}): Promise<{ missing: number; failed: number }> => {
  const missingIds = await findSecuritiesMissingHistory({ securityIds });
  const failures: { securityId: string; error: string }[] = [];

  for (const securityId of missingIds) {
    try {
      await syncHistoricalPrices(securityId);
    } catch (error) {
      failures.push({ securityId, error: (error as Error).message });
    }
  }

  // One line per run: a delisted security fails every time, and an outage fails all of them.
  if (failures.length > 0) {
    logger.warn('Price history backfill failed for some securities', { missing: missingIds.length, failures });
  }

  return { missing: missingIds.length, failed: failures.length };
};
