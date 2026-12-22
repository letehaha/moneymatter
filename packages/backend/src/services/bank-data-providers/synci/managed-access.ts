import {
  DEACTIVATION_REASON,
  FEATURES,
  MANAGED_SYNC_TRIAL_DAYS,
  type ManagedSync,
  isEntitledSubscription,
} from '@bt/shared/types';
import { isSelfHost } from '@config/is-self-host';
import type BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import FeatureUsages from '@models/feature-usages.model';
import { isPremiumOnSale } from '@services/billing/premium-sale';
import { getEntitlementsByUserId } from '@services/entitlements/resolve-entitlements.service';
import { addDays, min } from 'date-fns';

import { getSynciManagedConfig } from './managed-api-client';
import type { SynciMetadata } from './types';

const PLAN_GRACE_DAYS = 7;

const getManagedTrialStart = async ({ userId }: { userId: number }): Promise<Date | null> => {
  const usage = await FeatureUsages.findOne({
    where: { userId, feature: FEATURES.managed_bank_sync },
    attributes: ['trialStartedAt'],
  });
  return usage?.trialStartedAt ?? null;
};

/** What the user may do with managed bank sync right now, whether or not it is open to new connections. */
export const resolveManagedSync = async ({ userId }: { userId: number }): Promise<ManagedSync> => {
  const [entitlements, startedAt] = await Promise.all([
    getEntitlementsByUserId({ userId }),
    getManagedTrialStart({ userId }),
  ]);
  const now = Date.now();
  const appTrialEnd = entitlements.trialEndsAt ? new Date(entitlements.trialEndsAt) : null;
  const isOnAppTrial =
    !entitlements.plan &&
    !entitlements.subscriptions.some((subscription) => isEntitledSubscription(subscription)) &&
    !!appTrialEnd &&
    appTrialEnd.getTime() > now;

  const bankTrialEnd = startedAt && addDays(startedAt, MANAGED_SYNC_TRIAL_DAYS);
  // Bank sync ends with the app trial when that one ends first.
  const trialEnd = bankTrialEnd && isOnAppTrial ? min([bankTrialEnd, appTrialEnd]) : bankTrialEnd;
  const trialEndsAt = trialEnd?.toISOString() ?? null;

  if (entitlements.features.includes(FEATURES.managed_bank_sync)) return { access: 'plan', trialEndsAt };
  // The routes need this feature, and a lapsed user must not keep a paid bank connection.
  if (!entitlements.features.includes(FEATURES.bank_providers)) return { access: 'denied', trialEndsAt };
  if (trialEnd) return { access: trialEnd.getTime() > now ? 'trial' : 'denied', trialEndsAt };
  return { access: isOnAppTrial ? 'trial_available' : 'denied', trialEndsAt };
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
  return isOpen ? resolveManagedSync({ userId }) : null;
};
