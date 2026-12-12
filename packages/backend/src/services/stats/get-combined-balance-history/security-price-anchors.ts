import { connection } from '@models/connection';
import { QueryTypes } from 'sequelize';

import { type SecurityPriceRow, buildPriceLookup } from './security-price-lookup';

/**
 * Each security's last close per UTC day within `[fromDate, toDate]`, read from
 * the `SecurityDailyCloses` rollup (one row per security per UTC day, kept in
 * sync with `SecurityPricings` by triggers). Ordered by securityId then day
 * ascending, the order `buildPriceLookup` requires.
 */
export const loadDailySecurityPrices = async ({
  securityIds,
  fromDate,
  toDate,
}: {
  securityIds: string[];
  /** yyyy-MM-dd, inclusive. */
  fromDate: string;
  /** yyyy-MM-dd, inclusive. */
  toDate: string;
}): Promise<SecurityPriceRow[]> => {
  if (!securityIds.length) return [];
  return (await connection.sequelize.query(
    `
    SELECT "securityId", to_char("day", 'YYYY-MM-DD') AS "date", "priceClose"
      FROM "SecurityDailyCloses"
     WHERE "securityId" IN (:securityIds)
       AND "day" BETWEEN :fromDate AND :toDate
     ORDER BY "securityId", "day"
    `,
    {
      type: QueryTypes.SELECT,
      replacements: { securityIds, fromDate, toDate },
    },
  )) as SecurityPriceRow[];
};

/**
 * Build the security-price lookup the holdings replay reads, seeded with one
 * "last known" anchor per security from strictly BEFORE the preloaded window.
 *
 * Callers preload prices only within `[windowStart, windowEnd]`. A security whose
 * most recent stored price predates `windowStart` then has zero rows in the lookup,
 * so `createFindPriceForDate`'s backward binary-search finds nothing and returns
 * null — the replay values that holding at cost basis instead, and the difference
 * between cost and the last real close reads as a price move the market never made,
 * landing in `priceEffect` and `composition.holdingsValue`. The anchor is each
 * security's latest `SecurityDailyCloses` day before `windowStart`, one top-1 index
 * probe per security. (A security with no stored price anywhere is still absent
 * here — that is a price-coverage gap upstream, not a read-path bug.)
 *
 * `windowPrices` MUST already be sorted ascending by date within each securityId
 * (`loadDailySecurityPrices` returns them that way). Anchors are inserted first so
 * each security's date list stays globally ascending, which `buildPriceLookup`
 * requires for the binary search.
 */
export const buildPriceLookupWithPreWindowAnchors = async ({
  windowPrices,
  securityIds,
  windowStart,
}: {
  windowPrices: SecurityPriceRow[];
  securityIds: string[];
  /** yyyy-MM-dd — inclusive lower bound of the preloaded window. */
  windowStart: string;
}): Promise<ReturnType<typeof buildPriceLookup>> => {
  const preWindowAnchors = securityIds.length
    ? ((await connection.sequelize.query(
        `
        SELECT p."securityId", to_char(p."day", 'YYYY-MM-DD') AS "date", p."priceClose"
          FROM unnest(ARRAY[:securityIds]::uuid[]) AS s(id)
         CROSS JOIN LATERAL (
           SELECT "securityId", "day", "priceClose"
             FROM "SecurityDailyCloses"
            WHERE "securityId" = s.id
              AND "day" < :windowStart
            ORDER BY "day" DESC
            LIMIT 1
         ) p
        `,
        {
          type: QueryTypes.SELECT,
          replacements: { securityIds, windowStart },
        },
      )) as SecurityPriceRow[])
    : [];

  // Anchors first (each strictly older than every in-window date), then the
  // in-window rows in ascending date order — keeps each security's date list
  // ascending, and leaves the in-window rows to win the exact-date map.
  return buildPriceLookup([...preWindowAnchors, ...windowPrices]);
};
