import { GIFT_DURATION_MONTHS, PLANS } from '@bt/shared/types';
import type Gifts from '@models/gifts.model';
import { PLAN_BILLING_URL } from '@root/config';
import {
  BRAND_COLOR,
  MONO_FONT,
  appName,
  button,
  buildEmailShell,
  detailsTable,
  escapeHtml,
  firstWord,
  formatEmailDate,
  heading,
  imagePair,
  layoutRow,
  layoutTable,
  paragraph,
  smallPrint,
} from '@services/email';

import { tierLabel } from '../subscription-welcome-email-html';

type GiftEmailData = Pick<
  Gifts,
  'code' | 'tier' | 'buyerName' | 'recipientName' | 'recipientEmail' | 'message' | 'deliverAt'
>;

const formatGiftCode = ({ code }: { code: string }) => code.match(/.{1,4}/g)!.join('-');

const TIER_PITCH = {
  [PLANS.premium]: 'Premium adds bank sync we run for you, a higher AI usage cap and 10 household seats.',
  [PLANS.plus]: 'Plus adds bank sync, AI on our key, the FIRE planner and 5 household seats.',
  [PLANS.essential]: 'Essential adds imports, investments and loans, AI with your own key and 2 household seats.',
};

const tintBox = ({ inner, border }: { inner: string; border: string }) =>
  layoutTable({
    inner,
    attrs: ` class="tint" style="background-color: #f7f5fd; border: ${border}; border-radius: ${border.includes('dashed') ? 10 : 14}px"`,
  });

export const giftRecipientSubject = ({ gift }: { gift: GiftEmailData }) =>
  `${firstWord({ text: gift.buyerName })} sent you a year of ${appName} ${tierLabel({ tier: gift.tier })}`;

export const buildGiftRecipientHtml = ({ gift, expiresAt }: { gift: GiftEmailData; expiresAt: Date }): string => {
  const code = formatGiftCode({ code: gift.code });
  const label = tierLabel({ tier: gift.tier });

  const hero = layoutRow({
    inner: tintBox({
      inner: layoutRow({
        inner: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td align="center" style="font-size: 0; line-height: 0">${imagePair({ name: 'gifthero', width: 56, height: 56, alt: 'Gift', style: 'border-radius: 13px' })}</td></tr></table><div class="t1 h1" style="padding-top: 16px; font-size: 21px; line-height: 1.3; font-weight: 700; color: #18181b; letter-spacing: -0.3px">${escapeHtml(`${firstWord({ text: gift.buyerName })} sent you a year of ${label}`)}</div><div class="t3" style="padding-top: 6px; font-size: 15px; line-height: 1.5; color: #71717a">${escapeHtml(`${GIFT_DURATION_MONTHS} months of ${appName} ${label}, paid for.`)}</div>`,
        style: 'padding: 32px 24px; text-align: center',
        cls: '',
      }),
      border: '1px solid #ece8f8',
    }),
    style: 'padding: 28px 40px 0 40px',
  });

  const note = gift.message
    ? layoutRow({
        inner: layoutTable({
          inner: layoutRow({
            inner: `<div class="t2" style="font-size: 15px; line-height: 1.6; color: #3f3f46; font-style: italic; white-space: pre-line">“${escapeHtml(gift.message)}”</div><div class="t3" style="padding-top: 6px; font-size: 13px; color: #71717a">${escapeHtml(gift.buyerName)}</div>`,
            style: `padding: 2px 0 2px 16px; border-left: 3px solid ${BRAND_COLOR}`,
            cls: '',
          }),
        }),
        style: 'padding: 24px 40px 0 40px',
      })
    : '';

  const codeBox = layoutRow({
    inner: tintBox({
      inner: layoutRow({
        inner: `<div class="t3" style="font-size: 12px; color: #71717a; padding-bottom: 6px">Your gift code</div><div class="t1" style="font-family: ${MONO_FONT}; font-size: 20px; font-weight: 700; letter-spacing: 2px; color: #18181b">${escapeHtml(code)}</div>`,
        style: 'padding: 16px; text-align: center',
        cls: '',
      }),
      border: '1px dashed #c9bdf0',
    }),
    style: 'padding: 24px 40px 0 40px',
  });

  return buildEmailShell({
    innerHtml:
      hero +
      note +
      paragraph({ text: TIER_PITCH[gift.tier], pad: '20px 40px 0 40px' }) +
      codeBox +
      button({ label: 'Redeem your gift', href: `${PLAN_BILLING_URL}?gift=${encodeURIComponent(code)}` }) +
      smallPrint({
        text: `Redeem by ${formatEmailDate({ date: expiresAt })}. Your ${GIFT_DURATION_MONTHS} months start when you redeem. Already on a plan? The gift adds to it.`,
      }) +
      smallPrint({
        text: `The code works once, and anyone with it can redeem it, so keep this email to yourself. New to ${appName}? Create a free account first, then open the link again or enter the code in Settings → Plan & billing.`,
        pad: '12px 40px 0 40px',
      }),
    reason: `You get this email because someone sent a ${appName} gift to this address.`,
  });
};

export const buildGiftBuyerHtml = ({ gift }: { gift: GiftEmailData }): string => {
  const label = tierLabel({ tier: gift.tier });
  const scheduled = gift.deliverAt.getTime() > Date.now();
  return buildEmailShell({
    innerHtml:
      heading({ text: 'Your gift is on its way' }) +
      paragraph({ text: `${gift.recipientName} gets ${GIFT_DURATION_MONTHS} months of ${appName} ${label}.` }) +
      detailsTable({
        rows: [
          { label: 'To', value: gift.recipientName, sub: gift.recipientEmail },
          { label: 'Gift', value: `${label} · ${GIFT_DURATION_MONTHS} months` },
          // deliverAt is 09:00 buyer-local stored as UTC, so a formatted date can land on the previous day.
          scheduled
            ? {
                label: 'Delivery',
                value: 'On the day you picked',
                sub: `We email ${firstWord({ text: gift.recipientName })} the code that morning`,
              }
            : { label: 'Delivery', value: 'Sent just now' },
        ],
      }) +
      smallPrint({ text: 'Wrong email address, or need a refund? Reply to this email.', pad: '24px 40px 0 40px' }),
    reason: `You get this email because you bought a ${appName} gift.`,
  });
};
