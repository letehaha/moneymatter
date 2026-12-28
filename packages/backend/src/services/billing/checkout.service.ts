import {
  BILLING_PROVIDERS,
  BillingCycle,
  BillingTier,
  MANAGED_SYNC_TRIAL_DAYS,
  PLANS,
  Plan,
  STRIPE_PRICE_IDS,
  type StripeEnvironment,
  getActivePromotion,
  isDiscountableTier,
  isEntitledSubscription,
  isTerminalStripeStatus,
  isTerminalSubscription,
  ownsTierForLife,
} from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { captureException } from '@js/utils/sentry';
import BillingSubscriptions from '@models/billing-subscriptions.model';
import { FRONTEND_BASE_URL, PLAN_BILLING_URL } from '@root/config';
import { getManagedSyncOffer } from '@services/bank-data-providers/synci/managed-access';
import { isPremiumPoolFull } from '@services/bank-data-providers/synci/managed-pool';
import { getEmailForUser } from '@services/sharing/find-user-by-email.service';

import { LIFETIME_PLAN_KEY, assertNoHigherStripeRenewal } from './lifetime-purchase.service';
import { assertTierOnSale } from './premium-sale';
import { getStripeClient, getStripeEnv } from './stripe/client';

const OWNED_FOR_LIFE = 'You already own this plan for life.';
const ALREADY_SUBSCRIBED = 'Already subscribed. Use the billing portal to change the plan.';
export const MANAGED_BY_APP_STORE =
  'Your subscription is billed through the App Store. Manage it in your Apple ID settings.';
/** Created by hand under this fixed id in both Stripe modes; it applies only to Essential, Essential Lifetime and Plus. */
const EARLY_ADOPTER_COUPON_ID = 'early_adopter_50_plans';
/** One-time prices; a tier missing here is not sold for life. */
export const STRIPE_LIFETIME_PRICE_IDS: Record<StripeEnvironment, Partial<Record<BillingTier, string>>> = {
  test: { essential: 'price_1UnQdfCr9EksbtoDNgKFb19g' },
  live: { essential: 'price_1UnOd2CbCW2ZJsWzWT2zVUlq' },
};

/** Reuses the buyer's Stripe customer, else prefills their email. */
const stripeCustomerParams = async ({
  userId,
  customerId,
}: {
  userId: number;
  customerId: string | undefined;
}): Promise<{ customer?: string; customer_email?: string }> => {
  if (customerId) return { customer: customerId };
  const email = await getEmailForUser({ userId });
  if (email) return { customer_email: email };
  captureException({ error: new Error('Checkout has no email to hand Stripe'), context: { userId } });
  return {};
};

/** Coupons never stack: the early-adopter half price outranks any sale. Premium takes neither. */
const pickCouponId = ({
  plan,
  tier,
  cycle,
  now,
}: {
  plan: Plan | null;
  tier: BillingTier;
  cycle: BillingCycle;
  now: Date;
}): string | null => {
  if (!isDiscountableTier({ tier })) return null;
  return plan === PLANS.early_adopter
    ? EARLY_ADOPTER_COUPON_ID
    : (getActivePromotion({ now, tier, cycle })?.stripeCouponId ?? null);
};

/**
 * Stripe-hosted checkout with Managed Payments: Stripe is the merchant of record,
 * so tax and payment methods are resolved on its page, not here.
 */
export async function createCheckoutSession({
  userId,
  plan,
  lifetimePlan,
  tier,
  cycle,
  freeTrial,
}: {
  userId: number;
  plan: Plan | null;
  lifetimePlan: BillingTier | null;
  tier: BillingTier;
  cycle: BillingCycle;
  freeTrial?: { days: number; successUrl: string; cancelUrl: string };
}): Promise<{ url: string }> {
  assertTierOnSale({ tier });
  if (tier === PLANS.premium && (await isPremiumPoolFull({ userId }))) {
    throw new ValidationError({ message: t({ key: 'billing.premiumPoolFull' }) });
  }
  // Early adopters own Plus frozen at launch; what ships after is paid, at half price for life except Premium.
  if (ownsTierForLife({ plans: [plan, lifetimePlan], tier })) {
    throw new ValidationError({ message: OWNED_FOR_LIFE });
  }

  const priceId = STRIPE_PRICE_IDS[getStripeEnv()][tier][cycle];
  if (!priceId) throw new Error(`No Stripe price id configured for ${tier}.${cycle}`);

  // Latest Stripe row carries the customer to reuse; any non-terminal row means changes go through the portal.
  const subscriptions = await BillingSubscriptions.findAll({
    where: { userId },
    attributes: ['provider', 'externalCustomerId', 'status', 'currentPeriodEndsAt'],
    order: [['createdAt', 'DESC']],
  });
  if (subscriptions.some((s) => s.provider === BILLING_PROVIDERS.stripe && !isTerminalSubscription(s))) {
    throw new ValidationError({ message: ALREADY_SUBSCRIBED });
  }
  const gift = subscriptions.find(
    (s) =>
      s.provider === BILLING_PROVIDERS.gift &&
      isEntitledSubscription({ status: s.status, currentPeriodEndsAt: s.currentPeriodEndsAt }),
  );
  if (gift) {
    throw new ValidationError({
      message: t({
        key: 'gifts.checkoutBlocked',
        variables: { date: gift.currentPeriodEndsAt.toISOString().slice(0, 10) },
      }),
    });
  }
  // Apple keeps a failed renewal in billing retry for up to 60 days with no access, so only
  // an entitled Apple row blocks paying on the web.
  if (subscriptions.some((s) => s.provider === BILLING_PROVIDERS.apple && isEntitledSubscription(s))) {
    throw new ValidationError({ message: MANAGED_BY_APP_STORE });
  }

  const customerId = subscriptions.find((s) => s.provider === BILLING_PROVIDERS.stripe)?.externalCustomerId;
  if (customerId) {
    // The mirror only catches up on the webhook, so a second tab would pass the check above.
    const live = await getStripeClient().subscriptions.list({ customer: customerId, status: 'all', limit: 5 });
    if (live.data.some((s) => !isTerminalStripeStatus(s))) {
      throw new ValidationError({ message: ALREADY_SUBSCRIBED });
    }
  }
  const customerParams = await stripeCustomerParams({ userId, customerId });

  const coupon = pickCouponId({ plan, tier, cycle, now: new Date() });
  const session = await getStripeClient().checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    managed_payments: { enabled: true },
    client_reference_id: String(userId),
    subscription_data: {
      metadata: { userId: String(userId) },
      ...(freeTrial && { trial_period_days: freeTrial.days }),
    },
    ...(freeTrial && {
      payment_method_collection: 'always' as const,
      // The shortest Stripe allows, with a minute to spare: a page left open must not start a second trial later.
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    }),
    ...customerParams,
    // Stripe rejects a session that carries both `discounts` and `allow_promotion_codes`.
    ...(coupon ? { discounts: [{ coupon }] } : { allow_promotion_codes: isDiscountableTier({ tier }) }),
    success_url: freeTrial?.successUrl ?? `${PLAN_BILLING_URL}?checkout=success`,
    cancel_url: freeTrial?.cancelUrl ?? PLAN_BILLING_URL,
  });

  if (!session.url) throw new Error(`Stripe checkout session ${session.id} has no url`);
  return { url: session.url };
}

/**
 * The one-time trial of managed bank sync: Premium, free for its first days, with a card up front.
 * Every connected bank costs us money, so the card is what keeps fake signups out.
 */
export async function createBankTrialCheckoutSession({
  userId,
  plan,
  lifetimePlan,
  cycle,
}: {
  userId: number;
  plan: Plan | null;
  lifetimePlan: BillingTier | null;
  cycle: BillingCycle;
}): Promise<{ url: string }> {
  const offer = await getManagedSyncOffer({ userId });
  if (offer?.poolFull) throw new ValidationError({ message: t({ key: 'billing.premiumPoolFull' }) });
  if (offer?.access !== 'trial_available') {
    throw new ValidationError({ message: t({ key: 'billing.bankTrialUnavailable' }) });
  }

  const returnUrl = `${FRONTEND_BASE_URL}/accounts?connect=bank`;
  return createCheckoutSession({
    userId,
    plan,
    lifetimePlan,
    tier: PLANS.premium,
    cycle,
    freeTrial: {
      days: MANAGED_SYNC_TRIAL_DAYS,
      successUrl: `${returnUrl}&checkout=success`,
      cancelUrl: returnUrl,
    },
  });
}

/** One payment for a tier kept for life; the webhook grants it from the session's metadata. */
export async function createLifetimeCheckoutSession({
  userId,
  plan,
  lifetimePlan,
  tier,
}: {
  userId: number;
  plan: Plan | null;
  lifetimePlan: BillingTier | null;
  tier: BillingTier;
}): Promise<{ url: string }> {
  const priceId = STRIPE_LIFETIME_PRICE_IDS[getStripeEnv()][tier];
  if (!priceId) throw new ValidationError({ message: 'This plan is not sold for life.' });
  // The webhook refuses a second lifetime purchase after payment, so it is stopped here.
  if (lifetimePlan || ownsTierForLife({ plans: [plan], tier })) {
    throw new ValidationError({ message: OWNED_FOR_LIFE });
  }

  const subscriptions = await BillingSubscriptions.findAll({
    where: { userId },
    attributes: ['provider', 'externalCustomerId', 'status', 'currentPeriodEndsAt', 'tier', 'scheduledChange'],
    order: [['createdAt', 'DESC']],
  });
  // The grant cancels Stripe renewals only; an App Store subscription would keep charging.
  if (subscriptions.some((s) => s.provider === BILLING_PROVIDERS.apple && isEntitledSubscription(s))) {
    throw new ValidationError({ message: MANAGED_BY_APP_STORE });
  }
  assertNoHigherStripeRenewal({ subscriptions, tier });
  const customerId = subscriptions.find((s) => s.provider === BILLING_PROVIDERS.stripe)?.externalCustomerId;

  const session = await getStripeClient().checkout.sessions.create({
    mode: 'payment',
    line_items: [{ price: priceId, quantity: 1 }],
    managed_payments: { enabled: true },
    client_reference_id: String(userId),
    metadata: { [LIFETIME_PLAN_KEY]: tier },
    ...(await stripeCustomerParams({ userId, customerId })),
    ...(plan === PLANS.early_adopter
      ? { discounts: [{ coupon: EARLY_ADOPTER_COUPON_ID }] }
      : { allow_promotion_codes: true }),
    success_url: `${PLAN_BILLING_URL}?checkout=lifetime`,
    cancel_url: PLAN_BILLING_URL,
  });

  if (!session.url) throw new Error(`Stripe checkout session ${session.id} has no url`);
  return { url: session.url };
}
