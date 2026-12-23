import { type BillingTier, PLANS } from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';

/**
 * Kill switch for selling Premium; unset means off. Plus to Premium upgrades in the Stripe portal
 * are not covered: remove Premium from the portal's product list in the Dashboard as well.
 */
export const isPremiumOnSale = (): boolean => process.env.PREMIUM_ENABLED === 'true';

export const assertTierOnSale = ({ tier }: { tier: BillingTier }): void => {
  if (tier === PLANS.premium && !isPremiumOnSale()) {
    throw new ValidationError({ message: t({ key: 'billing.premiumUnavailable' }) });
  }
};
