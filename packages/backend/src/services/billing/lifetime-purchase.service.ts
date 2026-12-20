import {
  BILLING_PROVIDERS,
  type BillingTier,
  isHigherStripeRenewal,
  isTerminalSubscription,
  PLANS,
  ownsTierForLife,
  parseBillingTier,
} from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import { captureException } from '@js/utils/sentry';
import { invalidateAppUserCache } from '@middlewares/better-auth';
import BillingSubscriptions from '@models/billing-subscriptions.model';
import BillingWebhookEvents from '@models/billing-webhook-events.model';
import Users from '@models/users.model';
import { withTransaction } from '@services/common/with-transaction';
import { findUserByEmail } from '@services/sharing/find-user-by-email.service';
import type Stripe from 'stripe';

import { sendSubscriptionWelcomeEmail } from './send-subscription-welcome-email';
import { getStripeClient, idOf } from './stripe/client';
import { tierLabel } from './subscription-welcome-email-html';

type LifetimeCheckoutEvent = Stripe.CheckoutSessionCompletedEvent | Stripe.CheckoutSessionAsyncPaymentSucceededEvent;

const LIFETIME_EVENT_TYPES: readonly LifetimeCheckoutEvent['type'][] = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
];

export const isLifetimeCheckoutEvent = (event: Stripe.Event): event is LifetimeCheckoutEvent =>
  (LIFETIME_EVENT_TYPES as readonly string[]).includes(event.type);

/**
 * Set on sessions our lifetime checkout opens, and by hand on a Payment Link, which copies it onto
 * every session. The grant stamps it, with the buyer's id, onto the PaymentIntent so a refund can find both.
 */
export const LIFETIME_PLAN_KEY = 'lifetime_plan';
const LIFETIME_USER_KEY = 'userId';

/** Premium is never sold for life, even through a hand-made Payment Link. */
const parseLifetimePlan = ({ metadata }: { metadata: Stripe.Metadata | null | undefined }): BillingTier | null => {
  const tier = parseBillingTier({ value: metadata?.[LIFETIME_PLAN_KEY] });
  return tier === PLANS.premium ? null : tier;
};

const parseUserId = ({ value }: { value: string | null | undefined }): number | null => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** `client_reference_id` comes from our checkout or the link URL; the checkout email is the fallback. */
const findBuyer = async ({ session }: { session: Stripe.Checkout.Session }): Promise<Users | null> => {
  const referencedId = parseUserId({ value: session.client_reference_id });
  if (referencedId) {
    const user = await Users.findByPk(referencedId);
    if (user) return user;
    logger.warn(`Lifetime checkout ${session.id} references missing user ${referencedId}, matching by email`);
  }
  const email = session.customer_details?.email ?? session.customer_email;
  return email ? ((await findUserByEmail({ email }))?.appUser ?? null) : null;
};

export const assertNoHigherStripeRenewal = ({
  subscriptions,
  tier,
}: {
  subscriptions: Parameters<typeof isHigherStripeRenewal>[0]['subscription'][];
  tier: BillingTier;
}): void => {
  const higher = subscriptions.find((subscription) => isHigherStripeRenewal({ subscription, tier }));
  if (higher) {
    throw new ValidationError({
      message: t({ key: 'billing.higherPlanActive', variables: { plan: tierLabel({ tier: higher.tier }) } }),
    });
  }
};

/**
 * Lifetime or a gift replaces a subscription the user already pays for; the paid period still runs out.
 * A higher plan keeps renewing: a payment that bypassed the checkout guard must not downgrade the user.
 */
export const stopRenewals = async ({
  userId,
  tier,
  stripe,
}: {
  userId: number;
  tier: BillingTier;
  stripe: Stripe;
}): Promise<void> => {
  const live = (await BillingSubscriptions.findAll({ where: { userId } })).filter((s) => !isTerminalSubscription(s));
  for (const subscription of live) {
    if (isHigherStripeRenewal({ subscription, tier })) {
      captureException({
        error: new Error(`Bought ${tier} below a renewing ${subscription.tier} Stripe plan, which keeps renewing`),
        context: { userId, subscriptionId: subscription.externalSubscriptionId },
      });
    } else if (subscription.provider === BILLING_PROVIDERS.stripe) {
      await stripe.subscriptions.update(subscription.externalSubscriptionId, { cancel_at_period_end: true });
    } else if (subscription.provider === BILLING_PROVIDERS.apple && subscription.scheduledChange?.action !== 'cancel') {
      captureException({
        error: new Error('User still has an App Store subscription to cancel by hand'),
        context: { userId, subscriptionId: subscription.externalSubscriptionId },
      });
    }
  }
};

const grantLifetimePlan = withTransaction(
  async ({ eventId, userId, plan }: { eventId: string; userId: number; plan: BillingTier }): Promise<boolean> => {
    const [, created] = await BillingWebhookEvents.findOrCreate({ where: { eventId } });
    if (!created) return false;
    await Users.update({ lifetimePlan: plan }, { where: { id: userId } });
    return true;
  },
);

type LifetimeOutcome = 'granted' | 'duplicate' | 'ignored' | 'unmatched' | 'conflict';

/**
 * An unmatched or conflicting purchase answers 200: no retry can fix it, so it goes to
 * Sentry for a manual grant or refund instead.
 */
export async function handleLifetimePurchase({ event }: { event: LifetimeCheckoutEvent }): Promise<LifetimeOutcome> {
  const session = event.data.object;
  // A 100%-off promotion code completes the checkout as `no_payment_required`.
  if (session.mode !== 'payment' || session.payment_status === 'unpaid') return 'ignored';
  const plan = parseLifetimePlan({ metadata: session.metadata });
  if (!plan) {
    // A paid one-time session without the marker is a mistagged Payment Link.
    captureException({
      error: new Error('Paid one-time checkout carries no valid lifetime_plan'),
      context: { eventId: event.id, sessionId: session.id, metadata: session.metadata },
    });
    return 'ignored';
  }
  // Checked before the Stripe calls: a late redelivery must not cancel a subscription taken out since.
  if (await BillingWebhookEvents.findByPk(event.id)) return 'duplicate';

  const user = await findBuyer({ session });
  if (!user) {
    captureException({
      error: new Error('Lifetime purchase matches no account'),
      context: { eventId: event.id, sessionId: session.id },
    });
    return 'unmatched';
  }
  // A repeat purchase would let a refund of either payment revoke the plan the other still pays for.
  if (user.lifetimePlan || ownsTierForLife({ plans: [user.plan], tier: plan })) {
    captureException({
      error: new Error('Lifetime buyer already owns this tier for life'),
      context: {
        eventId: event.id,
        sessionId: session.id,
        userId: user.id,
        plan: user.plan,
        lifetimePlan: user.lifetimePlan,
      },
    });
    return 'conflict';
  }

  const stripe = getStripeClient();
  const paymentIntentId = idOf({ ref: session.payment_intent });
  if (paymentIntentId) {
    await stripe.paymentIntents.update(paymentIntentId, {
      metadata: { [LIFETIME_USER_KEY]: String(user.id), [LIFETIME_PLAN_KEY]: plan },
    });
  } else {
    captureException({
      error: new Error('Lifetime purchase has no PaymentIntent, so a refund cannot revoke it'),
      context: { eventId: event.id, sessionId: session.id, userId: user.id },
    });
  }
  await stopRenewals({ userId: user.id, tier: plan, stripe });

  if (!(await grantLifetimePlan({ eventId: event.id, userId: user.id, plan }))) return 'duplicate';
  if (user.authUserId) await invalidateAppUserCache({ authUserId: user.authUserId });
  await sendSubscriptionWelcomeEmail({ userId: user.id, tier: plan, closing: { kind: 'lifetime' } });
  return 'granted';
}

/** Ends the lifetime plan a lost payment bought. False when the payment bought none, or it is already gone. */
export async function revokeLifetimePurchase({
  paymentIntentId,
  stripe,
}: {
  paymentIntentId: string;
  stripe: Stripe;
}): Promise<boolean> {
  const { metadata } = await stripe.paymentIntents.retrieve(paymentIntentId);
  const plan = parseLifetimePlan({ metadata });
  const userId = parseUserId({ value: metadata[LIFETIME_USER_KEY] });
  if (!plan || !userId) return false;

  const user = await Users.findOne({ where: { id: userId, lifetimePlan: plan } });
  if (!user) {
    logger.warn(`Lifetime ${plan} payment ${paymentIntentId} lost, but user ${userId} no longer holds it`);
    return false;
  }
  await user.update({ lifetimePlan: null });
  if (user.authUserId) await invalidateAppUserCache({ authUserId: user.authUserId });
  logger.info(`Lifetime ${plan} revoked for user ${userId} after losing ${paymentIntentId}`);
  return true;
}
