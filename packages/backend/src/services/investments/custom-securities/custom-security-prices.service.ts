import type { CustomSecurityModel, CustomSecurityPriceInput } from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import SecurityPricing from '@models/investments/security-pricing.model';
import { withTransaction } from '@services/common/with-transaction';

import { findOwnSecurity, toModel } from './custom-securities.service';
import { writePrices } from './write-prices';

export const saveCustomSecurityPrices = withTransaction(
  async ({
    userId,
    id,
    prices,
  }: {
    userId: number;
    id: string;
    prices: CustomSecurityPriceInput[];
  }): Promise<CustomSecurityModel> => {
    const security = await findOwnSecurity({ userId, id, lock: true });
    await writePrices({ securityId: id, prices });

    return toModel({ security });
  },
);

export const deleteCustomSecurityPrice = withTransaction(
  async ({ userId, id, date }: { userId: number; id: string; date: string }): Promise<CustomSecurityModel> => {
    const security = await findOwnSecurity({ userId, id, lock: true });

    const price = await findOrThrowNotFound({
      query: SecurityPricing.findOne({ where: { securityId: id, date: new Date(date) } }),
      message: t({ key: 'investments.customSecurity.priceNotFound' }),
    });

    await price.destroy();

    return toModel({ security });
  },
);
