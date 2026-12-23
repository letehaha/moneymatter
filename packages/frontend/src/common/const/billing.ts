import { config } from '@/common/config';
import {
  BILLING_PROVIDERS,
  BILLING_TIERS,
  isEntitledSubscription,
  isTerminalSubscription,
  type BillingCycle,
  type BillingSubscriptionSummary,
  type BillingTier,
  type Entitlements,
  type Plan,
} from '@bt/shared/types';
import { isFuture } from 'date-fns';

/**
 * Self-hosted installs have no billing. Must stay a function: a module-level const would
 * freeze before the Docker entrypoint's runtime config reaches `window.__APP_CONFIG__`.
 */
export const isBillingEnabled = (): boolean => !config.isSelfHost;

/**
 * The row the plan card speaks for. Terminal and lapsed rows are history, kept only for the portal link.
 * A live gift wins over a provider row (redeeming sets that row to end, and the gift outlasts it),
 * unless that row has a higher tier: entitlements are the union, so the higher tier still applies.
 */
export const liveSubscription = ({
  entitlements,
}: {
  entitlements: Entitlements | null;
}): BillingSubscriptionSummary | null => {
  const live = (entitlements?.subscriptions ?? []).filter(
    (s) =>
      !isTerminalSubscription(s) &&
      isFuture(new Date(s.currentPeriodEndsAt)) &&
      !(s.currentPeriodStartsAt && isFuture(new Date(s.currentPeriodStartsAt))),
  );
  const gift = live.find((s) => s.provider === BILLING_PROVIDERS.gift);
  const higherTier = gift && live.find((s) => BILLING_TIERS.indexOf(s.tier) > BILLING_TIERS.indexOf(gift.tier));
  return higherTier ?? gift ?? live[0] ?? null;
};

type AnalyticsPlan = Plan | 'trial' | 'read_only' | 'legacy';

/** One label per user for the PostHog `plan` person property. A paid tier outranks a granted plan. */
export const analyticsPlan = ({ entitlements }: { entitlements: Entitlements }): AnalyticsPlan => {
  if (entitlements.readOnly) return 'read_only';
  const paid = entitlements.subscriptions.find((s) => isEntitledSubscription(s));
  if (paid) return paid.tier;
  if (entitlements.plan) return entitlements.plan;
  if (entitlements.trialEndsAt && isFuture(new Date(entitlements.trialEndsAt))) return 'trial';
  return 'legacy';
};

/**
 * Headline USD amounts, tax excluded. Stripe has no client-side price preview, so
 * the buyer's own currency and tax appear on the hosted checkout page instead.
 */
export const DISPLAY_PRICES: Record<BillingTier, Record<BillingCycle, number>> = {
  essential: { month: 5, year: 30 },
  plus: { month: 8, year: 55 },
  premium: { month: 12, year: 80 },
};

/** One payment for a tier kept for life; a tier missing here is not sold for life. */
export const LIFETIME_DISPLAY_PRICES: Partial<Record<BillingTier, number>> = { essential: 60 };

/** The `early_adopter_50_plans` coupon checkout applies for early adopters. */
export const EARLY_ADOPTER_PERCENT_OFF = 50;

const USD = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger',
});

export const formatUsd = (amount: number): string => USD.format(amount);

export const yearlySavings = ({ tier }: { tier: BillingTier }): number =>
  DISPLAY_PRICES[tier].month * 12 - DISPLAY_PRICES[tier].year;

/** Largest yearly discount across tiers, as a whole percent — the cycle toggle's "save up to" hint. */
export const MAX_YEARLY_SAVINGS_PERCENT = Math.max(
  ...BILLING_TIERS.map((tier) => Math.round((yearlySavings({ tier }) / (DISPLAY_PRICES[tier].month * 12)) * 100)),
);

/** i18n keys under `settings.planBilling.tiers.<tier>.features`. */
export const FEATURE_KEYS: Record<BillingTier, readonly string[]> = {
  essential: ['imports', 'investments', 'ownAiKey', 'backup', 'mcp', 'seats'],
  plus: ['everythingInEssential', 'bankProviders', 'ourAiKey', 'firePlanner', 'customCurrencies', 'seats'],
  premium: ['everythingInPlus', 'builtInBankSync', 'realtimePrices', 'higherAiCap', 'seats'],
};

/** Preselected in the plan picker. */
export const RECOMMENDED_TIER: BillingTier = 'plus';
