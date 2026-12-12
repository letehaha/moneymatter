import SecurityPricing from '@models/investments/security-pricing.model';

/** A security's close on one UTC day, as read from `SecurityDailyCloses`. */
export type SecurityPriceRow = Pick<SecurityPricing, 'securityId'> & {
  /** yyyy-MM-dd UTC day. */
  date: string;
  /** The DECIMAL column's exact string. */
  priceClose: string;
};

interface PriceLookup {
  /** Per-security ascending-date list, binary-searched by `createFindPriceForDate`. */
  pricesBySecurity: Map<string, Array<{ date: string; price: number }>>;
  /** Direct lookup keyed `${securityId}_${dateStr}` — last write wins on a repeated day. */
  pricesBySecurityAndDate: Map<string, number>;
}

/**
 * Index prices by security and yyyy-MM-dd day. Rows MUST be sorted ascending by
 * date so the per-security date list is ordered for the binary-search fallback;
 * on a repeated day the exact-match map keeps the last row.
 */
export const buildPriceLookup = (rows: SecurityPriceRow[]): PriceLookup => {
  const pricesBySecurity = new Map<string, Array<{ date: string; price: number }>>();
  const pricesBySecurityAndDate = new Map<string, number>();

  for (const { securityId, date, priceClose } of rows) {
    const priceValue = Number(priceClose);

    if (!pricesBySecurity.has(securityId)) {
      pricesBySecurity.set(securityId, []);
    }
    pricesBySecurity.get(securityId)!.push({ date, price: priceValue });
    pricesBySecurityAndDate.set(`${securityId}_${date}`, priceValue);
  }

  return { pricesBySecurity, pricesBySecurityAndDate };
};

/**
 * Closure factory: returns the price for `securityId` on `targetDate`, falling
 * back to the latest known prior price (handles weekends, holidays, sparse
 * coverage). Returns `null` when no price is on or before the target date.
 */
export const createFindPriceForDate = ({ pricesBySecurity, pricesBySecurityAndDate }: PriceLookup) => {
  return (securityId: string, targetDate: string): number | null => {
    const exactPrice = pricesBySecurityAndDate.get(`${securityId}_${targetDate}`);
    if (exactPrice !== undefined) return exactPrice;

    const prices = pricesBySecurity.get(securityId);
    if (!prices || prices.length === 0) return null;

    // Ascending by date: binary-search the latest entry with `date <= targetDate`
    // (gap-day fallback for weekends/holidays/sparse coverage).
    let lo = 0;
    let hi = prices.length - 1;
    let lastValidPrice: number | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (prices[mid]!.date <= targetDate) {
        lastValidPrice = prices[mid]!.price;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return lastValidPrice;
  };
};
