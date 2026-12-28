import {
  DISPLAY_PRICES,
  EARLY_ADOPTER_PERCENT_OFF,
  LIFETIME_DISPLAY_PRICES,
  RECOMMENDED_TIER,
  formatUsd,
  liveSubscription,
  yearlySavings,
} from '@/common/const/billing';
import type { Variant as StatusBadgeVariant } from '@/components/lib/ui/status-badge';
import {
  BILLING_PROVIDERS,
  BILLING_TIERS,
  PLANS,
  SUBSCRIPTION_STATUSES,
  TRIAL_DAYS,
  applyPercentOff,
  getActivePromotion,
  isDiscountableTier,
  isEntitledSubscription,
  isHigherStripeRenewal,
  isTerminalSubscription,
  ownsTierForLife,
  type BillingCycle,
  type BillingSubscriptionSummary,
  type BillingTier,
  type Entitlements,
  type Promotion,
} from '@bt/shared/types';
import { parseISO } from 'date-fns';

const TRIAL_URGENT_DAYS = 7;

/** `useI18n().t`, narrowed to the two shapes this page needs: named params and a plural count. */
export type Translate = (key: string, params?: Record<string, unknown> | number) => string;

interface StatusView {
  tone: 'info' | 'warning' | 'destructive' | null;
  title: string;
  badge: { variant: StatusBadgeVariant; label: string } | null;
  meta: string[];
  note: string;
}

/** Everything the request needs, so the page never derives a tier or cycle of its own. */
type TierAction =
  | { kind: 'checkout'; tier: BillingTier; cycle: BillingCycle }
  | { kind: 'portal'; flow?: 'subscription_update'; tier: BillingTier }
  | { kind: 'appStore' };

interface TierCta {
  label: string;
  variant: 'default' | 'outline';
  disabled: boolean;
  note: string;
  action: TierAction | null;
}

interface TierView {
  isCurrent: boolean;
  isRecommended: boolean;
  cta: TierCta;
  /** First-payment price for the selected cycle. Set only when checkout would apply the promotion. */
  promotion: { badge: string; price: number; renews: string } | null;
}

interface TrialProgress {
  used: number;
  total: number;
  left: number;
  percent: number;
  urgent: boolean;
}

/** The checkout Stripe just returned from, read off `?checkout=`. */
export type PendingCheckout = 'subscription' | 'lifetime';

interface LifetimeOffer {
  tier: BillingTier;
  price: number;
  /** Set when a discount lowers `price`. */
  regularPrice: number | null;
  /** The grant stops a running Stripe subscription from renewing. */
  renewalWarning: string | null;
}

export interface PlanBillingViewInput {
  entitlements: Entitlements | null;
  premiumOnSale: boolean;
  /** Premium shows with its prices, but can't be bought until Synci bank connections free up. */
  premiumPoolFull: boolean;
  selectedCycle: BillingCycle;
  pendingCheckout: PendingCheckout | null;
  activationOutcome: 'timedOut' | 'unreachable' | null;
  trialDaysLeft: number | null;
  t: Translate;
  formatDate: (iso: string) => string;
  now: Date;
}

interface PlanBillingView {
  status: StatusView | null;
  isActivating: boolean;
  lifetimeOffer: LifetimeOffer | null;
  trialProgress: TrialProgress | null;
  activeTier: BillingTier | null;
  lastTier: BillingTier | null;
  /** Plan changes, cancelation and payment happen in the App Store, never through checkout or the portal. */
  managedByAppStore: boolean;
  hasAppStoreSubscription: boolean;
  hasStripeSubscription: boolean;
  /** Premium renders as a real tier; otherwise it stays the roadmap card. */
  premiumAvailable: boolean;
  tiers: Record<BillingTier, TierView>;
  promotion: { title: string; subtitle: string; percentOff: number } | null;
}

export const buildPlanBillingView = ({
  entitlements,
  premiumOnSale,
  premiumPoolFull,
  selectedCycle,
  pendingCheckout,
  activationOutcome,
  trialDaysLeft,
  t,
  formatDate,
  now,
}: PlanBillingViewInput): PlanBillingView => {
  const tr = (key: string, params?: Record<string, unknown> | number) => t(`settings.planBilling.${key}`, params);

  const subscription = liveSubscription({ entitlements });
  const hasSubscriptions = Boolean(entitlements?.subscriptions.length);
  const premiumAvailable = premiumOnSale || premiumPoolFull || subscription?.tier === PLANS.premium;
  const isAvailable = ({ tier }: { tier: BillingTier }) => tier !== PLANS.premium || premiumAvailable;
  const endedTier = subscription ? null : (entitlements?.subscriptions.find(isTerminalSubscription)?.tier ?? null);
  const lastTier =
    endedTier && isAvailable({ tier: endedTier }) && !(endedTier === PLANS.premium && premiumPoolFull)
      ? endedTier
      : null;

  const activeTier =
    subscription &&
    isEntitledSubscription({ status: subscription.status, currentPeriodEndsAt: subscription.currentPeriodEndsAt })
      ? subscription.tier
      : null;
  const managedByAppStore = subscription?.provider === BILLING_PROVIDERS.apple;
  const activeGift = activeTier && subscription?.provider === BILLING_PROVIDERS.gift ? subscription : null;
  const hasProvider = (provider: BillingSubscriptionSummary['provider']) =>
    Boolean(entitlements?.subscriptions.some((sub) => sub.provider === provider));
  const plan = entitlements?.plan ?? null;
  const lifetimePlan = entitlements?.lifetimePlan ?? null;
  const isEarlyAdopter = plan === PLANS.early_adopter;
  const isActivating =
    (pendingCheckout === 'subscription' && !activeTier) || (pendingCheckout === 'lifetime' && !lifetimePlan);

  // Monthly and yearly are separate plans in the picker; only the exact one the user pays for is current.
  // A gift is not bought per cycle, so its tier is current on both tabs.
  const isCurrent = (tier: BillingTier) =>
    plan === tier ||
    lifetimePlan === tier ||
    (activeTier === tier && (activeGift !== null || subscription?.billingCycle === selectedCycle));
  const isRecommended = (tier: BillingTier) => !activeTier && !plan && tier === (lastTier ?? RECOMMENDED_TIER);

  // App Store prices are set per storefront in App Store Connect, so the web price would be wrong.
  const subscriptionAmount = (sub: BillingSubscriptionSummary) =>
    sub.provider === BILLING_PROVIDERS.apple
      ? tr('current.billedByAppStore')
      : `${formatUsd(DISPLAY_PRICES[sub.tier][sub.billingCycle])} ${tr(`perCycle.${sub.billingCycle}`)}`;

  const buildStatus = (): StatusView | null => {
    if (!entitlements) return null;

    if (activationOutcome) {
      return {
        tone: 'info',
        title: tr('current.activating'),
        badge: { variant: 'info', label: tr('status.processing') },
        meta: [],
        note: tr(activationOutcome === 'unreachable' ? 'current.activationUnreachable' : 'current.activationTimedOut'),
      };
    }

    if (isActivating) {
      return {
        tone: 'info',
        title: tr('current.activating'),
        badge: { variant: 'info', label: tr('status.processing') },
        meta: [tr('current.activatingNote')],
        note: '',
      };
    }

    if (subscription) {
      const title = tr('current.subscription', {
        tier: tr(`plans.${subscription.tier}`),
        cycle: tr(`cycle.${subscription.billingCycle}`),
      });
      const amount = subscriptionAmount(subscription);
      const endsAt = subscription.scheduledChange?.effectiveAt ?? subscription.currentPeriodEndsAt;
      const date = endsAt ? formatDate(endsAt) : '';

      if (subscription.provider === BILLING_PROVIDERS.gift) {
        return {
          tone: null,
          title: tr('current.gift', { tier: tr(`plans.${subscription.tier}`) }),
          badge: { variant: 'success', label: tr('status.gift') },
          meta: [tr('current.accessUntil', { date }), tr('current.noFurtherCharges')],
          note: '',
        };
      }

      if (subscription.status === SUBSCRIPTION_STATUSES.past_due) {
        return {
          tone: 'destructive',
          title,
          badge: { variant: 'destructive', label: tr('status.pastDue') },
          meta: [date && tr('current.accessContinuesUntil', { date }), amount].filter(Boolean) as string[],
          note: date ? tr('pastDueNote', { date }) : '',
        };
      }
      if (subscription.status === SUBSCRIPTION_STATUSES.paused) {
        return {
          tone: 'warning',
          title,
          badge: { variant: 'warning', label: tr('status.paused') },
          meta: [date && tr('current.resumesOn', { date }), amount].filter(Boolean) as string[],
          note: tr('current.pausedNote'),
        };
      }
      if (subscription.scheduledChange?.action === 'cancel') {
        return {
          tone: 'warning',
          title,
          badge: date
            ? { variant: 'warning', label: tr('status.endsOn', { date }) }
            : { variant: 'warning', label: tr('status.active') },
          meta: date
            ? [tr('current.accessUntil', { date }), tr('current.noFurtherCharges')]
            : [tr('current.noFurtherCharges')],
          note: tr('current.cancelNote'),
        };
      }
      return {
        tone: null,
        title,
        badge: { variant: 'success', label: tr('status.active') },
        meta: [date && tr('current.renewsOn', { date }), amount, tr('current.seats', entitlements.seats)].filter(
          Boolean,
        ) as string[],
        note:
          subscription.billingCycle === 'month' && !managedByAppStore
            ? tr('current.monthlyHint', { amount: formatUsd(yearlySavings({ tier: subscription.tier })) })
            : '',
      };
    }

    if (plan) {
      return {
        tone: null,
        title: tr('current.lifetime', { plan: tr(`plans.${plan}`) }),
        badge: { variant: 'success', label: tr(isEarlyAdopter ? 'status.earlyAdopter' : 'status.active') },
        meta: [
          tr(isEarlyAdopter ? 'current.lifetimeMeta' : 'current.lifetimePurchaseMeta'),
          tr('current.seats', entitlements.seats),
        ],
        note: isEarlyAdopter ? tr('current.earlyAdopterNote') : '',
      };
    }

    if (entitlements.readOnly) {
      return {
        tone: 'warning',
        title: tr(hasSubscriptions ? 'current.subscriptionEnded' : 'current.trialEnded'),
        badge: { variant: 'warning', label: tr('status.readOnly') },
        meta: [tr(hasSubscriptions ? 'current.endedMeta' : 'current.trialEndedMeta', { days: TRIAL_DAYS })],
        note: '',
      };
    }

    if (trialDaysLeft !== null) {
      return {
        tone: 'info',
        title: tr('current.trial', trialDaysLeft),
        badge: { variant: 'info', label: tr('status.trial') },
        meta: [
          entitlements.trialEndsAt && tr('current.trialEndsOn', { date: formatDate(entitlements.trialEndsAt) }),
          tr('current.noCard'),
          tr('current.trialExcluded'),
        ].filter(Boolean) as string[],
        note: '',
      };
    }

    return null;
  };

  const buildTrialProgress = (): TrialProgress | null => {
    if (trialDaysLeft === null || subscription || entitlements?.readOnly || isActivating) return null;
    const used = TRIAL_DAYS - trialDaysLeft;
    return {
      used,
      total: TRIAL_DAYS,
      left: trialDaysLeft,
      percent: (used / TRIAL_DAYS) * 100,
      urgent: trialDaysLeft <= TRIAL_URGENT_DAYS,
    };
  };

  const buildLifetimeOffer = (): LifetimeOffer | null => {
    const tier: BillingTier = 'essential';
    const regularPrice = LIFETIME_DISPLAY_PRICES[tier];
    // A return that never activated may still grant, so a second payment would need a refund.
    if (!entitlements || !regularPrice || isActivating || activationOutcome) return null;
    if (lifetimePlan || ownsTierForLife({ plans: [plan], tier })) return null;
    // The grant can't stop an App Store renewal, so those buyers would keep paying twice.
    if (entitlements.subscriptions.some((s) => s.provider === BILLING_PROVIDERS.apple && isEntitledSubscription(s))) {
      return null;
    }
    if (entitlements.subscriptions.some((s) => isHigherStripeRenewal({ subscription: s, tier }))) return null;

    // The grant sets every live Stripe subscription to cancel, paused ones included.
    const renewing = entitlements.subscriptions.find(
      (s) =>
        s.provider === BILLING_PROVIDERS.stripe && !isTerminalSubscription(s) && s.scheduledChange?.action !== 'cancel',
    );
    return {
      tier,
      price: isEarlyAdopter
        ? applyPercentOff({ price: regularPrice, percentOff: EARLY_ADOPTER_PERCENT_OFF })
        : regularPrice,
      regularPrice: isEarlyAdopter ? regularPrice : null,
      renewalWarning: renewing
        ? tr('lifetime.stopsRenewal', {
            tier: tr(`plans.${renewing.tier}`),
            date: formatDate(renewing.currentPeriodEndsAt),
          })
        : null,
    };
  };

  const buildCta = (tier: BillingTier): TierCta => {
    const tierName = tr(`tiers.${tier}.name`);
    const blocked = ({ note }: { note: string }): TierCta => ({
      label: tr('cta.getTier', { tier: tierName }),
      variant: 'outline',
      disabled: true,
      note,
      action: null,
    });

    if (isActivating)
      return { label: tr('cta.activating'), variant: 'outline', disabled: true, note: '', action: null };
    if (isCurrent(tier)) {
      return {
        label: tr(lifetimePlan === tier ? 'cta.ownedForLife' : 'currentPlan'),
        variant: 'outline',
        disabled: true,
        note: subscription?.status === SUBSCRIPTION_STATUSES.past_due ? tr('ctaNote.keepIt') : '',
        action: null,
      };
    }
    if (activeGift)
      return blocked({ note: tr('ctaNote.afterGift', { date: formatDate(activeGift.currentPeriodEndsAt) }) });
    if (tier === PLANS.premium && premiumPoolFull && subscription?.tier !== PLANS.premium) {
      return blocked({ note: t('billing.premiumPoolFull') });
    }
    // An unavailable Premium renders as the roadmap card, so its CTA is never shown.
    // Premium is sold on the web only, and web checkout refuses a user with an entitled App Store row.
    if (!isAvailable({ tier }) || (managedByAppStore && tier === PLANS.premium)) {
      return blocked({ note: managedByAppStore ? tr('ctaNote.webOnly') : '' });
    }
    if (managedByAppStore) {
      return {
        label: tr('manageInAppStore'),
        variant: 'outline',
        disabled: false,
        note: tr('ctaNote.viaAppStore'),
        action: { kind: 'appStore' },
      };
    }
    if (activeTier) {
      return {
        label:
          activeTier === tier
            ? tr('cta.switchToCycle', { cycle: tr(`cycle.${selectedCycle}`) })
            : tr('cta.switchTo', { tier: tierName }),
        variant:
          tier === RECOMMENDED_TIER && BILLING_TIERS.indexOf(tier) >= BILLING_TIERS.indexOf(activeTier)
            ? 'default'
            : 'outline',
        disabled: false,
        note: tr('ctaNote.viaPortal'),
        action: { kind: 'portal', flow: 'subscription_update', tier },
      };
    }
    if (subscription) {
      return {
        label: tr('manageBilling'),
        variant: 'outline',
        disabled: false,
        note: tr('ctaNote.viaPortal'),
        action: { kind: 'portal', tier },
      };
    }
    return {
      label: lastTier === tier ? tr('cta.subscribeAgain') : tr('cta.getTier', { tier: tierName }),
      variant: isRecommended(tier) ? 'default' : 'outline',
      disabled: false,
      note: tr(isEarlyAdopter && isDiscountableTier({ tier }) ? 'ctaNote.earlyAdopter' : 'ctaNote.billedToday'),
      action: { kind: 'checkout', tier, cycle: selectedCycle },
    };
  };

  // Checkout is the only path that applies a coupon, and early adopters keep their own.
  const promotionFor = ({ tier, cta }: { tier: BillingTier; cta: TierCta }): Promotion | null =>
    cta.action?.kind === 'checkout' && !isEarlyAdopter ? getActivePromotion({ now, tier, cycle: selectedCycle }) : null;

  const entries = BILLING_TIERS.map((tier) => {
    const cta = buildCta(tier);
    return { tier, cta, promotion: promotionFor({ tier, cta }) };
  });
  const promotionName = (promotion: Promotion) => tr(`promotion.names.${promotion.id}`);
  const tierView = ({ tier, cta, promotion }: (typeof entries)[number]): TierView => {
    const view = { isCurrent: isCurrent(tier), isRecommended: isRecommended(tier), cta, promotion: null };
    if (!promotion) return view;

    const regularPrice = DISPLAY_PRICES[tier][selectedCycle];
    const price = applyPercentOff({ price: regularPrice, percentOff: promotion.percentOff });
    return {
      ...view,
      cta: { ...cta, note: tr('promotion.billedToday', { amount: formatUsd(price) }) },
      promotion: {
        badge: tr('promotion.badge', { name: promotionName(promotion), percent: promotion.percentOff }),
        price,
        renews: tr(`promotion.renews.${selectedCycle}`, { amount: formatUsd(regularPrice) }),
      },
    };
  };
  const tiers = Object.fromEntries(entries.map((entry) => [entry.tier, tierView(entry)])) as Record<
    BillingTier,
    TierView
  >;
  const shownPromotion = entries.find((entry) => entry.promotion)?.promotion ?? null;

  return {
    status: buildStatus(),
    isActivating,
    lifetimeOffer: buildLifetimeOffer(),
    trialProgress: buildTrialProgress(),
    activeTier,
    lastTier,
    managedByAppStore,
    hasAppStoreSubscription: hasProvider(BILLING_PROVIDERS.apple),
    hasStripeSubscription: hasProvider(BILLING_PROVIDERS.stripe),
    premiumAvailable,
    tiers,
    promotion: shownPromotion && {
      title: tr('promotion.title', { name: promotionName(shownPromotion), percent: shownPromotion.percentOff }),
      // The UTC calendar day: a local-time format shows Dec 2 east of UTC for a Dec 1 23:59 UTC end.
      subtitle: tr('promotion.subtitle', {
        date: formatDate(parseISO(shownPromotion.endsAt.slice(0, 10)).toISOString()),
      }),
      percentOff: shownPromotion.percentOff,
    },
  };
};
