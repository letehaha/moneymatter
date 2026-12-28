import { AI_FEATURE } from './ai/settings';

export const PLANS = {
  essential: 'essential',
  plus: 'plus',
  premium: 'premium',
  early_adopter: 'early_adopter',
} as const;
export type Plan = (typeof PLANS)[keyof typeof PLANS];

/** Plans that can be bought. `early_adopter` is granted by hand, never sold. */
export type BillingTier = Exclude<Plan, typeof PLANS.early_adopter>;
/** Ranked lowest first; the frontend compares tiers by index. */
export const BILLING_TIERS = [PLANS.essential, PLANS.plus, PLANS.premium] as const satisfies readonly BillingTier[];

/** Never discounted: no early adopter coupon, promotion or promotion code. */
export const isDiscountableTier = ({ tier }: { tier: BillingTier }): boolean => tier !== PLANS.premium;

export const parseBillingTier = ({ value }: { value: string | null | undefined }): BillingTier | null =>
  value && (BILLING_TIERS as readonly string[]).includes(value) ? (value as BillingTier) : null;

export const BILLING_CYCLES = { month: 'month', year: 'year' } as const;
export type BillingCycle = (typeof BILLING_CYCLES)[keyof typeof BILLING_CYCLES];

/** `gift` rows are written on redemption of a gift code; no provider API stands behind them. */
export const BILLING_PROVIDERS = { stripe: 'stripe', apple: 'apple', gift: 'gift' } as const;
export type BillingProvider = (typeof BILLING_PROVIDERS)[keyof typeof BILLING_PROVIDERS];

export const GIFT_DURATION_MONTHS = 12;
/** An unredeemed code stops working this long after its email is sent. */
export const GIFT_CODE_VALID_MONTHS = 12;
export const GIFT_MAX_DELIVERY_DAYS = 365;
export const GIFT_MESSAGE_MAX_LENGTH = 500;
export const GIFT_NAME_MAX_LENGTH = 100;

export interface CreateGiftCheckoutBody {
  tier: BillingTier;
  buyerName: string;
  buyerEmail: string;
  recipientName: string;
  recipientEmail: string;
  message?: string;
  /** ISO instant the recipient email goes out; omitted or past means right after payment. */
  deliverAt?: string;
  /** Landing page path the checkout returns to, e.g. `/gift` or `/uk/gift`. */
  returnPath?: string;
}

export interface RedeemGiftResponse {
  tier: BillingTier;
  currentPeriodStartsAt: string;
  currentPeriodEndsAt: string;
}

export const SUBSCRIPTION_STATUSES = {
  active: 'active',
  trialing: 'trialing',
  past_due: 'past_due',
  paused: 'paused',
  canceled: 'canceled',
} as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[keyof typeof SUBSCRIPTION_STATUSES];

/** Statuses that still grant access while `currentPeriodEndsAt` is in the future. */
const ENTITLED_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  SUBSCRIPTION_STATUSES.active,
  SUBSCRIPTION_STATUSES.trialing,
  SUBSCRIPTION_STATUSES.past_due,
];

/** A mirrored Stripe subscription never leaves `canceled`. An Apple one can: a resubscribe or reversed refund reactivates it. */
export const TERMINAL_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [SUBSCRIPTION_STATUSES.canceled];

export const isTerminalSubscription = ({ status }: { status: SubscriptionStatus }): boolean =>
  TERMINAL_SUBSCRIPTION_STATUSES.includes(status);

/** Raw Stripe statuses that all mirror as `canceled`. For call sites reading a Stripe object directly. */
export const STRIPE_TERMINAL_STATUSES: readonly string[] = ['canceled', 'unpaid', 'incomplete', 'incomplete_expired'];

export const isTerminalStripeStatus = ({ status }: { status: string }): boolean =>
  STRIPE_TERMINAL_STATUSES.includes(status);

export const FEATURES = {
  bank_providers: 'bank_providers',
  operator_ai: 'operator_ai',
  backup_export: 'backup_export',
  backup_restore: 'backup_restore',
  data_export: 'data_export',
  attachments: 'attachments',
  invoice_matching: 'invoice_matching',
  fire_planner: 'fire_planner',
  budget_plan: 'budget_plan',
  smart_tracking: 'smart_tracking',
  goals: 'goals',
  custom_currencies: 'custom_currencies',
  custom_investments: 'custom_investments',
  portfolio_analytics: 'portfolio_analytics',
  watchlist: 'watchlist',
  managed_bank_sync: 'managed_bank_sync',
  two_factor: 'two_factor',
} as const;
export type Feature = (typeof FEATURES)[keyof typeof FEATURES];

/** Features a user without the entitlement may still run this many times, ever. */
export const FEATURE_TRIAL_LIMITS: Partial<Record<Feature, number>> = {
  [FEATURES.invoice_matching]: 5,
};
export const TRIALABLE_FEATURES = Object.keys(FEATURE_TRIAL_LIMITS) as Feature[];

/** Features a user without the entitlement may use for this many days from first open. */
export const FEATURE_TRIAL_DAYS = {
  [FEATURES.fire_planner]: 14,
  [FEATURES.smart_tracking]: 14,
  [FEATURES.goals]: 14,
  [FEATURES.portfolio_analytics]: 14,
  [FEATURES.watchlist]: 14,
} as const satisfies Partial<Record<Feature, number>>;
export type DayTrialableFeature = keyof typeof FEATURE_TRIAL_DAYS;
export const DAY_TRIALABLE_FEATURES = Object.keys(FEATURE_TRIAL_DAYS) as DayTrialableFeature[];

/**
 * Free days of the Premium subscription that a user on the MoneyMatter trial starts to try managed bank
 * sync. Kept out of `FEATURE_TRIAL_DAYS`: every bank costs money, so this one takes a card first.
 */
export const MANAGED_SYNC_TRIAL_DAYS = 14;
/** Banks a user may keep connected through managed bank sync. */
export const MANAGED_SYNC_BANK_LIMIT = { plan: 2, trial: 1 } as const;

export type ManagedSyncAccess = 'plan' | 'trial' | 'trial_available' | 'denied';

export const hasManagedAccess = (
  access: ManagedSyncAccess | null | undefined,
): access is keyof typeof MANAGED_SYNC_BANK_LIMIT => access === 'plan' || access === 'trial';

export interface ManagedSync {
  access: ManagedSyncAccess;
  /** End of the one-time managed sync trial, past or future; null until it starts. */
  trialEndsAt: string | null;
  /** Premium isn't sold: other users already take every bank connection we pay Synci for. */
  poolFull?: true;
}

export interface ConnectionManagedSync extends ManagedSync {
  /** When the bank connection is deleted; null while the user has access. */
  removesAt: string | null;
}

export interface FeatureTrial {
  startedAt: string;
  endsAt: string;
}

const ESSENTIAL_FEATURES: readonly Feature[] = [
  FEATURES.backup_export,
  FEATURES.backup_restore,
  FEATURES.data_export,
  FEATURES.attachments,
  FEATURES.budget_plan,
  FEATURES.goals,
  FEATURES.two_factor,
];
const PLUS_FEATURES: readonly Feature[] = [
  ...ESSENTIAL_FEATURES,
  FEATURES.bank_providers,
  FEATURES.operator_ai,
  FEATURES.invoice_matching,
  FEATURES.fire_planner,
  FEATURES.smart_tracking,
  FEATURES.custom_currencies,
  FEATURES.custom_investments,
  FEATURES.portfolio_analytics,
  FEATURES.watchlist,
];
const PREMIUM_FEATURES: readonly Feature[] = [...PLUS_FEATURES, FEATURES.managed_bank_sync];
/** Plus as of launch (2026-09-15), inlined: a feature added to ESSENTIAL_FEATURES later is paid for early adopters. */
const EARLY_ADOPTER_FEATURES: readonly Feature[] = [
  FEATURES.backup_export,
  FEATURES.backup_restore,
  FEATURES.data_export,
  FEATURES.attachments,
  FEATURES.bank_providers,
  FEATURES.operator_ai,
];

/**
 * Gates check `features.includes(x)`, never `plan === 'plus'`, so limiting
 * early adopters later is a one-line edit here.
 */
export const PLAN_FEATURES: Record<Plan, readonly Feature[]> = {
  essential: ESSENTIAL_FEATURES,
  plus: PLUS_FEATURES,
  premium: PREMIUM_FEATURES,
  early_adopter: EARLY_ADOPTER_FEATURES,
};

/**
 * Feature an AI feature needs to run on the server key. Unlisted ones need `operator_ai`; the user's own key always works.
 * Each one starts a day trial when the user turns it on, so it must be day-trialable.
 */
export const AI_FEATURE_ENTITLEMENTS = {
  [AI_FEATURE.trackerMatching]: FEATURES.smart_tracking,
} as const satisfies Partial<Record<AI_FEATURE, DayTrialableFeature>>;

export const getAiFeatureEntitlement = ({ feature }: { feature?: AI_FEATURE }): Feature =>
  (feature && (AI_FEATURE_ENTITLEMENTS as Partial<Record<AI_FEATURE, Feature>>)[feature]) ?? FEATURES.operator_ai;

export const hasServerAiEntitlement = ({
  entitlements,
  feature,
}: {
  entitlements: Pick<Entitlements, 'features'>;
  feature?: AI_FEATURE;
}): boolean => entitlements.features.includes(getAiFeatureEntitlement({ feature }));

export const SEATS_BY_PLAN: Record<Plan, number> = {
  essential: 2,
  plus: 5,
  premium: 10,
  early_adopter: 5,
};

/**
 * Paid only. Restoring into a fresh trial account would renew the trial indefinitely;
 * two-factor is offered to paying accounts.
 */
export const TRIAL_EXCLUDED_FEATURES: readonly Feature[] = [FEATURES.backup_restore, FEATURES.two_factor];

export const TRIAL_DAYS = 40;

/** How long early adopters get `budget_plan`, counted from their first budget plan. */
export const EARLY_ADOPTER_BUDGET_TRIAL_DAYS = 40;

export interface ScheduledChange {
  action: 'cancel' | 'resume';
  effectiveAt: string;
}

export interface BillingSubscriptionSummary {
  provider: BillingProvider;
  externalSubscriptionId: string;
  tier: BillingTier;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  currentPeriodEndsAt: string;
  /** Set on a gift queued behind other paid access; it grants nothing before this. */
  currentPeriodStartsAt?: string | null;
  scheduledChange: ScheduledChange | null;
}

export interface Entitlements {
  features: readonly Feature[];
  readOnly: boolean;
  seats: number;
  /** Granted plan, else the lifetime tier: shipped iOS builds read a lifetime buyer's plan here. */
  plan: Plan | null;
  /** Tier bought once, through the in-app checkout or a Stripe Payment Link. */
  lifetimePlan: BillingTier | null;
  trialEndsAt: string | null;
  /** End of the early adopter budget trial, past or future, once a first plan started it. Null outside that trial. */
  budgetPlanTrialEndsAt: string | null;
  subscriptions: BillingSubscriptionSummary[];
  /** Tries already spent against `FEATURE_TRIAL_LIMITS`. Absent key means zero. */
  trialUsage: Partial<Record<Feature, number>>;
  /** Day-based feature trials that were started. Active ones are already merged into `features`. */
  featureTrials: Partial<Record<Feature, FeatureTrial>>;
}

/** Access runs while the status is entitled and `now` falls inside the paid period. */
export const isEntitledSubscription = ({
  status,
  currentPeriodEndsAt,
  currentPeriodStartsAt,
  now = Date.now(),
}: {
  status: SubscriptionStatus;
  currentPeriodEndsAt: Date | string;
  currentPeriodStartsAt?: Date | string | null;
  now?: number;
}): boolean =>
  ENTITLED_SUBSCRIPTION_STATUSES.includes(status) &&
  new Date(currentPeriodEndsAt).getTime() > now &&
  (!currentPeriodStartsAt || new Date(currentPeriodStartsAt).getTime() <= now);

/** A Stripe plan above `tier` that still renews: lifetime or a gift for `tier` must not cancel it. */
export const isHigherStripeRenewal = ({
  subscription,
  tier,
}: {
  subscription: Pick<BillingSubscriptionSummary, 'provider' | 'tier' | 'status'> & {
    currentPeriodEndsAt: Date | string;
    currentPeriodStartsAt?: Date | string | null;
    scheduledChange: Pick<ScheduledChange, 'action'> | null;
  };
  tier: BillingTier;
}): boolean =>
  subscription.provider === BILLING_PROVIDERS.stripe &&
  isEntitledSubscription(subscription) &&
  subscription.scheduledChange?.action !== 'cancel' &&
  BILLING_TIERS.indexOf(subscription.tier) > BILLING_TIERS.indexOf(tier);

const holdsPaidTier = ({
  entitlements,
  tiers,
}: {
  entitlements: Pick<Entitlements, 'plan' | 'lifetimePlan' | 'subscriptions'>;
  tiers: readonly BillingTier[];
}): boolean =>
  tiers.some((tier) => entitlements.plan === tier || entitlements.lifetimePlan === tier) ||
  entitlements.subscriptions.some((s) => tiers.includes(s.tier) && isEntitledSubscription(s));

/** Plus or Premium. Early adopters and trials hold Plus features without paying for Plus. */
export const hasPaidPlus = ({
  entitlements,
}: {
  entitlements: Pick<Entitlements, 'plan' | 'lifetimePlan' | 'subscriptions'>;
}): boolean => holdsPaidTier({ entitlements, tiers: [PLANS.plus, PLANS.premium] });

export const hasPaidPremium = ({
  entitlements,
}: {
  entitlements: Pick<Entitlements, 'plan' | 'lifetimePlan' | 'subscriptions'>;
}): boolean => holdsPaidTier({ entitlements, tiers: [PLANS.premium] });

/** A granted Plus covers Essential too. Premium is never owned for life: each user costs a bank connection every month. */
export const ownsTierForLife = ({ plans, tier }: { plans: readonly (Plan | null)[]; tier: BillingTier }): boolean =>
  tier !== PLANS.premium && (plans.includes(PLANS.plus) || plans.includes(tier));

export type StripeEnvironment = 'test' | 'live';

type TierIds = Record<BillingTier, Record<BillingCycle, string>>;
/** Premium is sold on the web only. */
type AppleTier = Exclude<BillingTier, typeof PLANS.premium>;

/**
 * Stripe price ids are per-mode: a `price_` minted in test mode does not resolve
 * in live mode. Checkout is opened with them, and the subscription webhook
 * reverse-maps them to a tier.
 */
export const STRIPE_PRICE_IDS: Record<StripeEnvironment, TierIds> = {
  test: {
    essential: {
      month: 'price_1UFEyOCr9EksbtoDs07fbGbC',
      year: 'price_1UFFVbCr9EksbtoD5iKVymgZ',
    },
    plus: {
      month: 'price_1UFFVcCr9EksbtoDQ5DGIZwT',
      year: 'price_1UFFVcCr9EksbtoD8Se3s8YZ',
    },
    premium: {
      month: 'price_1Uoj2aCr9EksbtoDmhWpJCyM',
      year: 'price_1Uoj2bCr9EksbtoDkijW74w9',
    },
  },
  live: {
    essential: {
      month: 'price_1UFwoOCbCW2ZJsWzt8NATzaF',
      year: 'price_1UFwoOCbCW2ZJsWzaulBTaX7',
    },
    plus: {
      month: 'price_1UFwoKCbCW2ZJsWzW9eLs06J',
      year: 'price_1UFwoKCbCW2ZJsWzuJ2Slpz2',
    },
    premium: {
      month: 'price_1Uoj2ECbCW2ZJsWzWKCsgnn4',
      year: 'price_1Uoj2JCbCW2ZJsWzD0u9sRfs',
    },
  },
};

const findTierById = ({ ids, id }: { ids: Partial<TierIds>; id: string | undefined }) => {
  if (!id) return null;
  for (const tier of BILLING_TIERS) {
    for (const billingCycle of Object.values(BILLING_CYCLES)) {
      if (ids[tier]?.[billingCycle] === id) return { tier, billingCycle };
    }
  }
  return null;
};

export const resolveTierByPriceId = ({
  env,
  priceId,
}: {
  env: StripeEnvironment;
  priceId: string;
}): { tier: BillingTier; billingCycle: BillingCycle } | null =>
  findTierById({ ids: STRIPE_PRICE_IDS[env], id: priceId });

/** One App Store subscription group, Plus ranked above Essential. Same ids in Sandbox and Production. */
export const APPLE_PRODUCT_IDS: Record<AppleTier, Record<BillingCycle, string>> = {
  essential: {
    month: 'app.moneymatter.mobile.essential.month',
    year: 'app.moneymatter.mobile.essential.year',
  },
  plus: {
    month: 'app.moneymatter.mobile.plus.month',
    year: 'app.moneymatter.mobile.plus.year',
  },
};

export const resolveTierByAppleProductId = ({
  productId,
}: {
  productId: string | undefined;
}): { tier: BillingTier; billingCycle: BillingCycle } | null => findTierById({ ids: APPLE_PRODUCT_IDS, id: productId });
