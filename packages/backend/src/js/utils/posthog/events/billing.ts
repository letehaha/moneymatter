import type { BillingCycle, BillingProvider, BillingTier, SubscriptionStatus } from '@bt/shared/types';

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

/**
 * Track the end of a free trial. An `active` outcome comes about an hour before Stripe charges the card:
 * a `subscription_payment_failed` right after it means the trial has not paid. Stripe has the final answer.
 */
export function trackSubscriptionTrialEnded({
  userId,
  provider,
  tier,
  billingCycle,
  outcome,
}: {
  userId: string | number;
  provider: BillingProvider;
  tier: BillingTier;
  billingCycle: BillingCycle;
  outcome: Exclude<SubscriptionStatus, 'trialing'>;
}): void {
  trackEvent({
    userId,
    event: 'subscription_trial_ended',
    properties: { provider, tier, billing_cycle: billingCycle, outcome },
  });
}

/**
 * Track a charge that failed: the first one after a trial, or a renewal.
 */
export function trackSubscriptionPaymentFailed({
  userId,
  provider,
  tier,
  billingCycle,
}: {
  userId: string | number;
  provider: BillingProvider;
  tier: BillingTier;
  billingCycle: BillingCycle;
}): void {
  trackEvent({
    userId,
    event: 'subscription_payment_failed',
    properties: { provider, tier, billing_cycle: billingCycle },
  });
}
