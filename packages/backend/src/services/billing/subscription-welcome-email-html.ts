import { type BillingCycle, type BillingTier, PLANS } from '@bt/shared/types';
import { PLAN_BILLING_URL } from '@root/config';
import {
  BRAND_COLOR,
  appName,
  appUrl,
  button,
  buttonLink,
  buildEmailShell,
  callout,
  escapeHtml,
  firstWord,
  formatEmailDate,
  imagePair,
  layoutRow,
  layoutTable,
  smallPrint,
  textLink,
} from '@services/email';

const TIER_LABELS: Record<BillingTier, string> = { essential: 'Essential', plus: 'Plus', premium: 'Premium' };

export const tierLabel = ({ tier }: { tier: BillingTier }) => TIER_LABELS[tier];

export type WelcomeClosing =
  | { kind: 'renewing'; billingCycle: BillingCycle; renewsAt: Date }
  | { kind: 'ending'; billingCycle: BillingCycle; endsAt: Date }
  | { kind: 'lifetime' }
  | { kind: 'gift'; gifterName: string; endsAt: Date };

export type WelcomeTrigger = 'bankSync' | 'ai' | 'fire' | 'seats' | 'none';

export interface SeatsInfo {
  initials: string;
  used: number;
  total: number;
}

type FeatureKey = 'bank' | 'ai' | 'fire' | 'seats' | 'imports' | 'invest' | 'aiOwn';

interface Feature {
  vis?: string;
  alt?: string;
  title: string;
  text: string;
  cta: string;
  path: string;
}

const IMAGE_FEATURES: Record<Exclude<FeatureKey, 'seats'>, Feature> = {
  bank: {
    vis: 'bank-card',
    alt: 'Three bank transactions, each marked Synced',
    title: 'Bank sync',
    text: 'LunchFlow, SimpleFIN, Monobank and Akahu.',
    cta: 'Connect a bank',
    path: '/accounts/integrations',
  },
  ai: {
    vis: 'ai',
    alt: "A McDonald's transaction getting the Restaurants category with an AI tag",
    title: 'AI on our key',
    text: 'Categorize and ask questions. No API key needed.',
    cta: 'Try AI',
    path: '/settings/ai',
  },
  fire: {
    vis: 'fire',
    alt: 'Chart where investment income rises until it covers spending',
    title: 'FIRE planner',
    text: 'See when your savings can cover your spending.',
    cta: 'Open the planner',
    path: '/analytics/fire',
  },
  imports: {
    vis: 'imports',
    alt: 'CSV, OFX, YNAB and Wallet files turning into an import marked complete',
    title: 'Imports',
    text: 'Bring history from CSV, OFX, YNAB, Wallet or MS Money.',
    cta: 'Import data',
    path: '/settings/data-management/import',
  },
  invest: {
    vis: 'invest',
    alt: 'An index fund, a bond fund and a car loan tracked side by side',
    title: 'Investments and loans',
    text: 'Track portfolios, loans, vehicles and ventures.',
    cta: 'Add an asset',
    path: '/investments',
  },
  aiOwn: {
    vis: 'ai-own',
    alt: 'A transaction categorized by AI, and an API key marked Connected',
    title: 'AI with your key',
    text: 'Connect your own API key to use the AI features.',
    cta: 'Add a key',
    path: '/settings/ai',
  },
};

const seatsFeature = ({ seats, tier }: { seats: SeatsInfo; tier: BillingTier }): Feature => ({
  title: `${seats.total} household seats`,
  text: `${seats.used} of ${seats.total} seats used. ${tier === PLANS.essential ? 'Share your finances with up to two people.' : 'Invite the people you share money with.'}`,
  cta: 'Invite someone',
  path: '/settings/sharing',
});

const TIER_FEATURES: Record<BillingTier, FeatureKey[]> = {
  premium: ['bank', 'ai', 'fire', 'seats'],
  plus: ['bank', 'ai', 'fire', 'seats'],
  essential: ['imports', 'invest', 'aiOwn', 'seats'],
};

const TRIGGER_FEATURES: Record<BillingTier, Partial<Record<WelcomeTrigger, FeatureKey>>> = {
  premium: { bankSync: 'bank', ai: 'ai', fire: 'fire', seats: 'seats' },
  plus: { bankSync: 'bank', ai: 'ai', fire: 'fire', seats: 'seats' },
  essential: { ai: 'aiOwn', seats: 'seats' },
};

/** The owner, then one circle per seat; seats count accepted recipients only. */
const avatars = ({ seats, size }: { seats: SeatsInfo; size: number }) => {
  const circle = `display: inline-block; margin: 0 2px; border-radius: ${size / 2}px; vertical-align: middle`;
  const owner = `<span style="${circle}; width: ${size}px; height: ${size}px; background-color: ${BRAND_COLOR}; color: #ffffff; font-size: ${Math.round(size * 0.38)}px; font-weight: 700; line-height: ${size}px; text-align: center">${escapeHtml(seats.initials)}</span>`;
  const seatCircles = Array.from({ length: seats.total }, (_, i) =>
    i < seats.used
      ? `<span style="${circle}; width: ${size}px; height: ${size}px; background-color: #c9bdf0"></span>`
      : `<span class="av0" style="${circle}; width: ${size - 3}px; height: ${size - 3}px; border: 1.5px dashed #c9bdf0"></span>`,
  ).join('');
  return owner + seatCircles;
};

const seatVisual = ({
  seats,
  height,
  size,
  width,
}: {
  seats: SeatsInfo;
  height: number;
  size: number;
  width: string;
}) =>
  layoutTable({
    inner: `<tr><td align="center" valign="middle" class="${height > 100 ? 'sv' : ''}" style="height: ${height}px">${avatars({ seats, size })}</td></tr>`,
    attrs: ` class="tint" style="width: ${width}; background-color: #f6f4fc; border-radius: ${height > 100 ? '11px 11px 0 0' : '8px'}"`,
  });

const featureImage = ({
  feature,
  width,
  height,
  radius,
}: {
  feature: Feature;
  width: number;
  height: number;
  radius: string;
}) =>
  imagePair({
    name: feature.vis!,
    width,
    height,
    alt: feature.alt!,
    style: `width: 100%; height: auto; border-radius: ${radius}`,
  });

const cardText = ({ feature }: { feature: Feature }) =>
  `<div class="t1" style="font-size: 15px; font-weight: 700; color: #18181b">${escapeHtml(feature.title)}</div><div class="t3" style="padding-top: 4px; font-size: 13px; line-height: 1.5; color: #71717a">${escapeHtml(feature.text)}</div><div style="padding-top: 10px"><a href="${escapeHtml(`${appUrl}${feature.path}`)}" class="lk" style="font-size: 13px; font-weight: 700; color: #6d4fc0; text-decoration: none">${escapeHtml(feature.cta)} →</a></div>`;

const gridCard = ({ feature, seats }: { feature: Feature; seats: SeatsInfo }) =>
  `<td class="stack" width="50%" valign="top" style="padding: 6px">${layoutTable({
    inner: `<tr><td style="font-size: 0; line-height: 0">${feature.vis ? featureImage({ feature, width: 232, height: 145, radius: '11px 11px 0 0' }) : seatVisual({ seats, height: 145, size: 30, width: '100%' })}</td></tr><tr><td style="padding: 14px 16px 16px 16px">${cardText({ feature })}</td></tr>`,
    attrs: ' class="card" style="background-color: #ffffff; border: 1px solid #e4e4e7; border-radius: 12px"',
  })}</td>`;

const grid = ({ features, seats }: { features: Feature[]; seats: SeatsInfo }) => {
  const cards = features.map((feature) => gridCard({ feature, seats }));
  const rows = Array.from(
    { length: Math.ceil(cards.length / 2) },
    (_, i) => `<tr>${cards.slice(i * 2, i * 2 + 2).join('')}</tr>`,
  );
  return layoutRow({
    inner: layoutTable({ inner: rows.join('') }),
    style: 'padding: 18px 34px 0 34px',
    cls: 'gg',
  });
};

const compactList = ({ label, features, seats }: { label: string; features: Feature[]; seats: SeatsInfo }) =>
  layoutRow({
    inner:
      `<div class="t3" style="font-size: 13px; font-weight: 600; color: #71717a; padding-bottom: 4px">${escapeHtml(label)}</div>` +
      layoutTable({
        inner: features
          .map(
            (feature) =>
              `<tr><td width="128" valign="top" class="ln" style="width: 128px; padding: 14px 0; border-top: 1px solid #f0f0f2">${feature.vis ? featureImage({ feature, width: 128, height: 80, radius: '8px' }) : seatVisual({ seats, height: 80, size: 16, width: '128px' })}</td><td valign="top" class="ln" style="padding: 14px 0 14px 16px; border-top: 1px solid #f0f0f2">${cardText({ feature })}</td></tr>`,
          )
          .join(''),
      }),
    style: 'padding: 28px 40px 0 40px',
  });

const leadCard = ({ feature, seats, isBank }: { feature: Feature; seats: SeatsInfo; isBank: boolean }) => {
  const title = isBank ? 'You upgraded for bank sync' : feature.title;
  const text = isBank
    ? 'Connect LunchFlow, SimpleFIN, Monobank or Akahu, and new transactions arrive on their own.'
    : feature.text;
  const visual = !feature.vis
    ? seatVisual({ seats, height: 190, size: 36, width: '100%' })
    : isBank
      ? imagePair({
          name: 'bank-wide',
          width: 478,
          height: 239,
          alt: "Bank transactions from Starbucks, McDonald's and Uber, each marked Synced",
          style: 'width: 100%; height: auto; border-radius: 11px 11px 0 0',
        })
      : featureImage({ feature, width: 478, height: 299, radius: '11px 11px 0 0' });
  return layoutRow({
    inner: layoutTable({
      inner: `<tr><td style="font-size: 0; line-height: 0">${visual}</td></tr><tr><td style="padding: 20px 24px 24px 24px"><div class="t1" style="font-size: 18px; line-height: 1.35; font-weight: 700; color: #18181b">${escapeHtml(title)}</div><div class="t2" style="padding-top: 6px; font-size: 15px; line-height: 1.6; color: #3f3f46">${escapeHtml(text)}</div><div style="padding-top: 20px">${buttonLink({ label: isBank ? 'Connect your first bank' : feature.cta, href: `${appUrl}${feature.path}` })}</div></td></tr>`,
      attrs: ' class="card" style="background-color: #ffffff; border: 1px solid #e4e4e7; border-radius: 12px"',
    }),
    style: 'padding: 24px 40px 0 40px',
  });
};

const STATUS_MARKS = {
  premium: { name: 'spark', alt: 'Premium' },
  plus: { name: 'spark', alt: 'Plus' },
  essential: { name: 'ess', alt: 'Essential' },
  gift: { name: 'gift', alt: 'Gift' },
};

const statusLine = ({ mark, title, sub }: { mark: keyof typeof STATUS_MARKS; title: string; sub: string }) =>
  layoutRow({
    inner:
      layoutTable({
        inner: `<tr><td valign="middle" style="width: 36px; font-size: 0; line-height: 0">${imagePair({ ...STATUS_MARKS[mark], width: 36, height: 36, style: 'border-radius: 9px' })}</td><td valign="middle" class="t1 h1" style="padding-left: 14px; font-size: 24px; line-height: 1.25; font-weight: 700; color: #18181b; letter-spacing: -0.3px">${escapeHtml(title)}</td></tr>`,
        width: 'auto',
      }) +
      `<p class="t2" style="margin: 10px 0 0 0; font-size: 15px; line-height: 1.6; color: #3f3f46">${escapeHtml(sub)}</p>`,
    style: 'padding: 28px 40px 0 40px',
  });

const CYCLE_LABELS: Record<BillingCycle, string> = { month: 'Monthly', year: 'Yearly' };

const closingLine = ({ closing, tier }: { closing: WelcomeClosing; tier: BillingTier }) => {
  const manage = `Manage in ${textLink({ label: 'Settings → Plan & billing', href: PLAN_BILLING_URL })}`;
  switch (closing.kind) {
    case 'renewing':
      return `${CYCLE_LABELS[closing.billingCycle]} · renews ${formatEmailDate({ date: closing.renewsAt })} · ${manage}`;
    case 'ending':
      return `${CYCLE_LABELS[closing.billingCycle]} · ends ${formatEmailDate({ date: closing.endsAt })} · ${manage}`;
    case 'lifetime':
      return `Lifetime plan · no renewals · ${manage}`;
    case 'gift':
      return escapeHtml(
        `Gift from ${closing.gifterName} · ${tierLabel({ tier })} until ${formatEmailDate({ date: closing.endsAt })}`,
      );
  }
};

const founderParagraph = ({ text, top }: { text: string; top: number }) =>
  `<p class="t2" style="margin: ${top}px 0 0 0; font-size: 15px; line-height: 1.6; color: #3f3f46">${escapeHtml(text)}</p>`;

const founderNote = () => {
  return layoutRow({
    inner: `<div class="ln" style="border-top: 1px solid #f0f0f2; padding-top: 24px">${founderParagraph({ text: "If something doesn't work the way you expect, reply to this email. It comes straight to me.", top: 0 })}${founderParagraph({ text: "You'll only hear from us about your account, billing, sharing and the alerts you set up. No newsletters.", top: 12 })}<p class="t1" style="margin: 16px 0 0 0; font-size: 14px; font-weight: 600; color: #18181b">${escapeHtml(`Dmytro, founder of ${appName}`)}</p></div>`,
    style: 'padding: 24px 40px 0 40px',
  });
};

export const subscriptionWelcomeSubject = ({ tier, closing }: { tier: BillingTier; closing: WelcomeClosing }) =>
  closing.kind === 'gift'
    ? `${firstWord({ text: closing.gifterName })}'s gift is active. Here's what you can use now`
    : `You're on ${tierLabel({ tier })}. Here's what you can use now`;

export const buildSubscriptionWelcomeHtml = ({
  tier,
  closing,
  seats,
  trigger = 'none',
}: {
  tier: BillingTier;
  closing: WelcomeClosing;
  seats: SeatsInfo;
  trigger?: WelcomeTrigger;
}): string => {
  const label = tierLabel({ tier });
  const isGift = closing.kind === 'gift';
  const featureOf = ({ key }: { key: FeatureKey }) =>
    key === 'seats' ? seatsFeature({ seats, tier }) : IMAGE_FEATURES[key];
  const leadKey = isGift ? undefined : TRIGGER_FEATURES[tier][trigger];

  const status = statusLine({
    mark: isGift ? 'gift' : tier,
    title: isGift ? `${firstWord({ text: closing.gifterName })}’s gift is active` : `${label} is on`,
    sub: isGift
      ? `You have ${appName} ${label} on web and mobile. Start with any of these.`
      : leadKey
        ? 'Your plan is active on web and mobile.'
        : 'Your plan is active on web and mobile. Start with any of these.',
  });

  const features = leadKey
    ? leadCard({ feature: featureOf({ key: leadKey }), seats, isBank: leadKey === 'bank' }) +
      compactList({
        label: `Also in ${label}`,
        features: TIER_FEATURES[tier].filter((key) => key !== leadKey).map((key) => featureOf({ key })),
        seats,
      })
    : grid({ features: TIER_FEATURES[tier].map((key) => featureOf({ key })), seats });

  const bankSyncUpsell =
    tier === PLANS.essential
      ? callout({
          lead: 'Want bank sync?',
          html: `Plus adds LunchFlow, SimpleFIN, Monobank and Akahu. ${textLink({ label: 'Compare plans', href: PLAN_BILLING_URL, bold: true })}`,
        })
      : '';

  return buildEmailShell({
    innerHtml:
      status +
      features +
      bankSyncUpsell +
      (leadKey ? '' : button({ label: `Open ${appName}`, href: appUrl })) +
      smallPrint({ html: closingLine({ closing, tier }), pad: '28px 40px 0 40px' }) +
      founderNote(),
    reason: `You get this email because you have a ${appName} account.`,
  });
};
