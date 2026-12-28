import {
  BILLING_PROVIDERS,
  DEACTIVATION_REASON,
  FEATURES,
  MANAGED_SYNC_TRIAL_DAYS,
  type BillingSubscriptionSummary,
  type ManagedSync,
  PLANS,
  SUBSCRIPTION_STATUSES,
  hasManagedAccess,
  isEntitledSubscription,
} from '@bt/shared/types';
import { isSelfHost } from '@config/is-self-host';
import type BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import FeatureUsages from '@models/feature-usages.model';
import { isPremiumOnSale } from '@services/billing/premium-sale';
import { getEntitlementsByUserId } from '@services/entitlements/resolve-entitlements.service';
import { addDays, addMonths, addYears, isFuture, subDays } from 'date-fns';

import { getSynciManagedConfig } from './managed-api-client';
import { isPremiumPoolFull } from './managed-pool';
import type { SynciMetadata } from './types';

const PLAN_GRACE_DAYS = 7;

const getManagedTrialStart = async ({ userId }: { userId: number }): Promise<Date | null> => {
  const usage = await FeatureUsages.findOne({
    where: { userId, feature: FEATURES.managed_bank_sync },
    attributes: ['trialStartedAt'],
  });
  return usage?.trialStartedAt ?? null;
};

/** Allows for Stripe opening the paid period minutes off the trial end we compute. */
const PERIOD_TOLERANCE_DAYS = 2;

/** What one entitled Premium subscription gives: until its first charge lands, no more than the trial did. */
const getSubscriptionAccess = ({
  subscription,
  trialEnd,
}: {
  subscription: BillingSubscriptionSummary;
  trialEnd: Date | null;
}): 'plan' | 'trial' | 'denied' => {
  const { status, provider, billingCycle } = subscription;
  if (status === SUBSCRIPTION_STATUSES.trialing) return 'trial';
  if (!trialEnd || provider !== BILLING_PROVIDERS.stripe) return 'plan';

  const firstPeriodEnd = billingCycle === 'year' ? addYears(trialEnd, 1) : addMonths(trialEnd, 1);
  const periodEnd = new Date(subscription.currentPeriodEndsAt);
  const isPastFirstPeriod = periodEnd > addDays(firstPeriodEnd, PERIOD_TOLERANCE_DAYS);
  // A period that ends sooner comes from a trial ended early, which Stripe charges on the spot.
  const isFirstPeriod = !isPastFirstPeriod && periodEnd >= subDays(firstPeriodEnd, PERIOD_TOLERANCE_DAYS);

  // Stripe opens the paid period before it charges the card: the subscription reads `active` for about an
  // hour after the trial, so for a day that is no proof of payment.
  if (status === SUBSCRIPTION_STATUSES.active)
    return isFirstPeriod && isFuture(addDays(trialEnd, 1)) ? 'trial' : 'plan';

  // Stripe retries a failed charge for weeks. A card that never paid must not hold a bank for that long;
  // a paying user whose renewal fails keeps it.
  return status === SUBSCRIPTION_STATUSES.past_due && !isPastFirstPeriod ? 'denied' : 'plan';
};

/** What the user may do with managed bank sync right now, whether or not it is open to new connections. */
export const resolveManagedSync = async ({ userId }: { userId: number }): Promise<ManagedSync> => {
  const [entitlements, startedAt] = await Promise.all([
    getEntitlementsByUserId({ userId }),
    getManagedTrialStart({ userId }),
  ]);
  const trialEnd = startedAt && addDays(startedAt, MANAGED_SYNC_TRIAL_DAYS);
  const trialEndsAt = trialEnd?.toISOString() ?? null;
  const entitled = entitlements.subscriptions.filter((subscription) => isEntitledSubscription(subscription));

  if (entitlements.features.includes(FEATURES.managed_bank_sync)) {
    const accesses = entitled
      .filter(({ tier }) => tier === PLANS.premium)
      .map((subscription) => getSubscriptionAccess({ subscription, trialEnd }));
    if (entitlements.plan === PLANS.premium || accesses.length === 0 || accesses.includes('plan')) {
      return { access: 'plan', trialEndsAt };
    }
    return { access: accesses.includes('trial') ? 'trial' : 'denied', trialEndsAt };
  }

  const isOnAppTrial =
    !entitlements.plan &&
    entitled.length === 0 &&
    !!entitlements.trialEndsAt &&
    new Date(entitlements.trialEndsAt).getTime() > Date.now();
  return { access: isOnAppTrial && !startedAt ? 'trial_available' : 'denied', trialEndsAt };
};

/** When a lapsed connection is deleted at Synci; null while the user has access. A trial gets no grace days. */
export const getManagedRemovalDate = ({
  connection,
}: {
  connection: Pick<BankDataProviderConnections, 'metadata'>;
}): Date | null => {
  const metadata = connection.metadata as SynciMetadata | null;
  // A backup can carry the lapse date of a connection whose Synci user is long gone.
  if (!metadata?.managedLapsedAt || metadata.deactivationReason === DEACTIVATION_REASON.RESTORED) return null;
  return addDays(new Date(metadata.managedLapsedAt), metadata.managedTrial ? 0 : PLAN_GRACE_DAYS);
};

/** Null when managed sync takes no new connections; existing ones keep syncing and renewing. */
export const getManagedSyncOffer = async ({ userId }: { userId: number }): Promise<ManagedSync | null> => {
  const isOpen =
    getSynciManagedConfig() !== null &&
    process.env.DISABLE_BANK_LINKING !== 'true' &&
    (isSelfHost() || isPremiumOnSale());
  if (!isOpen) return null;
  const managedSync = await resolveManagedSync({ userId });
  if (hasManagedAccess(managedSync.access) || !(await isPremiumPoolFull({ userId }))) return managedSync;
  return { ...managedSync, access: 'denied', poolFull: true };
};
