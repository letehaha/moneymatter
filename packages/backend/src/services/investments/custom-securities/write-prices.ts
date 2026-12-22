import type { CustomSecurityPriceInput } from '@bt/shared/types';
import { Money } from '@common/types/money';
import SecurityPricing from '@models/investments/security-pricing.model';

const MANUAL_PRICE_SOURCE = 'manual';

/** Adds the prices, replacing the ones already stored for the same days. Dates must be unique. */
export const writePrices = ({ securityId, prices }: { securityId: string; prices: CustomSecurityPriceInput[] }) =>
  SecurityPricing.bulkCreate(
    prices.map(({ date, price }) => ({
      securityId,
      date: new Date(date),
      priceClose: Money.fromDecimal(price),
      source: MANUAL_PRICE_SOURCE,
    })),
    { updateOnDuplicate: ['priceClose', 'source', 'updatedAt'] },
  );
