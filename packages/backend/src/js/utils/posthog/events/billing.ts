import type { BillingCycle, BillingProvider, BillingTier } from '@bt/shared/types';

import { trackEvent } from '../index';

/**
 * Track a new subscription: its first paid period, or its free trial.
 */
export function trackSubscriptionStarted({
  userId,
  provider,
  tier,
  billingCycle,
  isTrial,
}: {
  userId: string | number;
  provider: BillingProvider;
  tier: BillingTier;
  billingCycle: BillingCycle;
  isTrial: boolean;
}): void {
  trackEvent({
    userId,
    event: 'subscription_started',
    properties: {
      provider,
      tier,
      billing_cycle: billingCycle,
      is_trial: isTrial,
    },
  });
}
