import {
  BILLING_PROVIDERS,
  FEATURES,
  MANAGED_SYNC_TRIAL_DAYS,
  PLANS,
  SUBSCRIPTION_STATUSES,
  type SubscriptionStatus,
  TERMINAL_SUBSCRIPTION_STATUSES,
} from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import {
  trackSubscriptionPaymentFailed,
  trackSubscriptionStarted,
  trackSubscriptionTrialEnded,
} from '@js/utils/posthog/events';
import BillingSubscriptions from '@models/billing-subscriptions.model';
import BillingWebhookEvents from '@models/billing-webhook-events.model';
import FeatureUsages from '@models/feature-usages.model';
import Users from '@models/users.model';
import { withTransaction } from '@services/common/with-transaction';
import { markTrialStarted } from '@services/entitlements/feature-trial.service';
import { subDays } from 'date-fns';
import { Op, UniqueConstraintError } from 'sequelize';

import { requeueGifts } from './gifts/queue-gifts';
import { sendSubscriptionWelcomeEmail } from './send-subscription-welcome-email';
import type { ParsedSubscriptionEvent } from './stripe/parse-webhook';

type WebhookOutcome = 'processed' | 'duplicate' | 'ignored' | 'stale';

/**
 * `event.created` has second granularity, so a same-second pair can arrive out of order.
 * Only `deleted` wins such a tie against a canceled row: a subscription must never be
 * resurrected by the `updated` Stripe emitted alongside the `deleted`.
 */
const isStale = ({ existing, event }: { existing: BillingSubscriptions; event: ParsedSubscriptionEvent }): boolean => {
  if (existing.providerUpdatedAt > event.providerUpdatedAt) return true;
  if (existing.providerUpdatedAt < event.providerUpdatedAt) return false;
  return existing.status === SUBSCRIPTION_STATUSES.canceled && event.eventType !== 'customer.subscription.deleted';
};

/**
 * `subscription.metadata.userId` is authoritative: our checkout session writes it
 * server-side. Subscriptions created in Stripe's dashboard carry none and map
 * through a mirrored customer id instead.
 */
const findUserId = async ({ event }: { event: ParsedSubscriptionEvent }): Promise<number | null> => {
  if (event.userId) return event.userId;

  const byCustomer = await BillingSubscriptions.findOne({
    where: { provider: event.provider, externalCustomerId: event.externalCustomerId },
    attributes: ['userId'],
    order: [['createdAt', 'DESC']],
  });
  return byCustomer?.userId ?? null;
};

interface WebhookResult {
  outcome: WebhookOutcome;
  startedForUserId?: number;
  statusChange?: { userId: number; from: SubscriptionStatus };
}

const handleBillingWebhookImpl = async ({ event }: { event: ParsedSubscriptionEvent }): Promise<WebhookResult> => {
  if (event.eventId) {
    const [, created] = await BillingWebhookEvents.findOrCreate({ where: { eventId: event.eventId } });
    if (!created) return { outcome: 'duplicate' };
  }

  const existing = await BillingSubscriptions.findOne({
    where: { provider: event.provider, externalSubscriptionId: event.externalSubscriptionId },
    lock: true,
  });
  if (existing && isStale({ existing, event })) return { outcome: 'stale' };

  let userId = existing?.userId ?? null;
  if (!existing) {
    const candidate = await findUserId({ event });
    // Account deletion cancels in Stripe and cascades the mirror rows away, so the echo
    // of that cancel still carries the metadata of a user that no longer exists.
    userId = candidate && (await Users.count({ where: { id: candidate } })) > 0 ? candidate : null;
  }
  if (!userId) {
    if (event.status === SUBSCRIPTION_STATUSES.canceled) return { outcome: 'ignored' };
    // Throwing rolls back the BillingWebhookEvents marker, so Stripe's retry of the
    // same event is processed rather than dismissed as a duplicate.
    throw new Error(
      `Billing webhook could not be mapped to a user: subscription ${event.externalSubscriptionId}, customer ${event.externalCustomerId}`,
    );
  }

  // Uses up the one-time bank trial, whatever happens to this subscription later.
  if (event.tier === PLANS.premium && event.status === SUBSCRIPTION_STATUSES.trialing) {
    await markTrialStarted({ userId, feature: FEATURES.managed_bank_sync });
    // Counted back from Stripe's own trial end, which a late webhook or an extension moves off `NOW()`.
    await FeatureUsages.update(
      { trialStartedAt: subDays(event.currentPeriodEndsAt, MANAGED_SYNC_TRIAL_DAYS) },
      { where: { userId, feature: FEATURES.managed_bank_sync } },
    );
  }

  const fields = {
    externalCustomerId: event.externalCustomerId,
    status: event.status,
    tier: event.tier,
    billingCycle: event.billingCycle,
    currentPeriodEndsAt: event.currentPeriodEndsAt,
    scheduledChange: event.scheduledChange,
    providerUpdatedAt: event.providerUpdatedAt,
  };
  if (existing) {
    const from = existing.status;
    await existing.update(fields);
    await requeueGifts({ userId });
    return { outcome: 'processed', ...(from !== event.status && { statusChange: { userId, from } }) };
  }

  if (event.provider === BILLING_PROVIDERS.stripe && event.status !== SUBSCRIPTION_STATUSES.canceled) {
    const other = await BillingSubscriptions.findOne({
      where: {
        userId,
        provider: BILLING_PROVIDERS.stripe,
        status: { [Op.notIn]: [...TERMINAL_SUBSCRIPTION_STATUSES] },
      },
      attributes: ['externalSubscriptionId'],
    });
    // Two checkouts finished side by side: both renew, and only support can cancel and refund one.
    if (other) {
      logger.error(
        { message: '[Billing] User has two live Stripe subscriptions', error: new Error('Duplicate subscription') },
        { userId, subscriptionIds: [other.externalSubscriptionId, event.externalSubscriptionId] },
      );
    }
  }

  await BillingSubscriptions.create({
    userId,
    provider: event.provider,
    externalSubscriptionId: event.externalSubscriptionId,
    ...fields,
  });
  await requeueGifts({ userId });
  return {
    outcome: 'processed',
    ...(event.status !== SUBSCRIPTION_STATUSES.canceled && { startedForUserId: userId }),
  };
};

const handleBillingWebhookInTransaction = withTransaction(handleBillingWebhookImpl);

/**
 * Two deliveries for a subscription with no row yet (an Apple purchase sync racing its
 * `SUBSCRIBED` notification) both pass the row lock, and the later insert hits the unique
 * index. Rerunning turns it into an update of the row the first one committed.
 */
const runInTransaction = async ({ event }: { event: ParsedSubscriptionEvent }): Promise<WebhookResult> => {
  try {
    return await handleBillingWebhookInTransaction({ event });
  } catch (error) {
    if (error instanceof UniqueConstraintError) return handleBillingWebhookInTransaction({ event });
    throw error;
  }
};

export const handleBillingWebhook = async ({ event }: { event: ParsedSubscriptionEvent }): Promise<WebhookOutcome> => {
  const { outcome, startedForUserId, statusChange } = await runInTransaction({ event });
  // Tracked after commit so a rolled-back webhook never reports a conversion.
  if (statusChange) {
    const { provider, tier, billingCycle, status } = event;
    const subscription = { userId: statusChange.userId, provider, tier, billingCycle };
    if (statusChange.from === SUBSCRIPTION_STATUSES.trialing && status !== SUBSCRIPTION_STATUSES.trialing) {
      trackSubscriptionTrialEnded({ ...subscription, outcome: status });
    }
    if (status === SUBSCRIPTION_STATUSES.past_due) trackSubscriptionPaymentFailed(subscription);
  }
  if (startedForUserId) {
    trackSubscriptionStarted({
      userId: startedForUserId,
      provider: event.provider,
      tier: event.tier,
      billingCycle: event.billingCycle,
      isTrial: event.status === SUBSCRIPTION_STATUSES.trialing,
    });
    if (event.status === SUBSCRIPTION_STATUSES.active || event.status === SUBSCRIPTION_STATUSES.trialing) {
      await sendSubscriptionWelcomeEmail({
        userId: startedForUserId,
        tier: event.tier,
        closing:
          event.scheduledChange?.action === 'cancel'
            ? { kind: 'ending', billingCycle: event.billingCycle, endsAt: event.currentPeriodEndsAt }
            : { kind: 'renewing', billingCycle: event.billingCycle, renewsAt: event.currentPeriodEndsAt },
      });
    }
  }
  return outcome;
};
