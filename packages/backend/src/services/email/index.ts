import { DEFAULT_LOCALE } from '@bt/shared/i18n/locales';
import { EnvVar, isEnvConfigured } from '@common/utils/env';
import { t } from '@i18n/index';
import { Resend } from 'resend';

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const isEmailEnabled = isEnvConfigured(EnvVar.RESEND_API_KEY, process.env.RESEND_API_KEY);
export const resend = isEmailEnabled ? new Resend(process.env.RESEND_API_KEY) : null;
export const fromEmail = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
export const appName = process.env.AUTH_RP_NAME || 'MoneyMatter';
export const appUrl = process.env.APP_URL || 'https://moneymatter.app';

/** Served by the landing site, so images keep working for self-hosted instances too. */
const EMAIL_ASSET_BASE = 'https://moneymatter.app/img/email';

export const BRAND_COLOR = '#7355BE';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
export const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

const MOBILE_CSS =
  '@media (max-width: 480px){.g{padding-left:20px!important;padding-right:20px!important}.gg{padding-left:14px!important;padding-right:14px!important}.wrap{padding:16px 8px 24px 8px!important}.stack{display:block!important;width:100%!important;box-sizing:border-box}.h1{font-size:22px!important}.sv{height:190px!important}}';

const DARK_COLOR_RULES: [string, string][] = [
  ['.bg', 'background-color:#0f0f12!important'],
  ['.card', 'background-color:#18181b!important;border-color:#2e2e35!important'],
  ['.t1', 'color:#f4f4f5!important'],
  ['.t2', 'color:#d4d4d8!important'],
  ['.t3', 'color:#a1a1aa!important'],
  ['.ln', 'border-color:#2a2a30!important'],
  ['.box', 'background-color:#202026!important;border-color:#2e2e35!important'],
  ['.tint', 'background-color:#1d1a27!important;border-color:#2c2840!important'],
  ['.lk', 'color:#b4a2f5!important'],
  ['.red', 'color:#f87171!important'],
  ['.av0', 'border-color:#4b3f78!important'],
  ['.pill', 'background-color:#2a2440!important;color:#c9bbf7!important'],
];
const DARK_IMAGE_RULES = '.li{display:none!important}.di{display:block!important}';

const DARK_CSS = `@media (prefers-color-scheme: dark){${DARK_COLOR_RULES.map(([sel, decl]) => `${sel}{${decl}}`).join('')}${DARK_IMAGE_RULES}}${DARK_COLOR_RULES.map(([sel, decl]) => `[data-ogsc] ${sel}{${decl}}`).join('')}`;

type Content = { text: string; html?: never } | { html: string; text?: never };
const renderContent = (content: Content) => (content.html !== undefined ? content.html : escapeHtml(content.text));

/** `auto` omits the width attribute, so Outlook desktop sizes the table to its content. */
export const layoutTable = ({
  inner,
  attrs = '',
  width = '100%',
}: {
  inner: string;
  attrs?: string;
  width?: '100%' | 'auto';
}) =>
  `<table role="presentation"${width === 'auto' ? '' : ` width="${width}"`} cellpadding="0" cellspacing="0" border="0"${attrs}>${inner}</table>`;

export const layoutRow = ({ inner, style, cls = 'g' }: { inner: string; style: string; cls?: string }) =>
  `<tr><td class="${cls}" style="${style}">${inner}</td></tr>`;

/** Light image plus its dark twin; Outlook desktop ignores the dark-mode CSS, so it never gets the twin. */
export const imagePair = ({
  name,
  width,
  height,
  alt,
  style,
}: {
  name: string;
  width: number;
  height: number;
  alt: string;
  style: string;
}) => {
  const attrs = `width="${width}" height="${height}" alt="${escapeHtml(alt)}"`;
  return `<img class="li" src="${EMAIL_ASSET_BASE}/${name}-light.png" ${attrs} style="display: block; border: 0; ${style}"><!--[if !mso]><!--><img class="di" src="${EMAIL_ASSET_BASE}/${name}-dark.png" ${attrs} style="display: none; border: 0; ${style}"><!--<![endif]-->`;
};

const footerLink = ({ label, href }: { label: string; href: string }) =>
  `<a href="${escapeHtml(href)}" class="t3" style="color: #71717a">${escapeHtml(label)}</a>`;

/** `innerHtml` is a sequence of `<tr>` rows; `reason` is the plain-text line that says why the email was sent. */
export const buildEmailShell = ({
  innerHtml,
  reason,
  locale = DEFAULT_LOCALE,
}: {
  innerHtml: string;
  reason: string;
  locale?: string;
}): string => {
  const safeAppName = escapeHtml(appName);
  const header = layoutRow({
    inner: layoutTable({
      inner: `<tr><td valign="middle" style="width: 28px"><img src="${EMAIL_ASSET_BASE}/logo.png" width="28" height="28" alt="${safeAppName}" style="display: block; border-radius: 7px; border: 0"></td><td valign="middle" class="t1" style="padding-left: 8px; font-size: 16px; font-weight: 700; color: #18181b; letter-spacing: -0.2px">${safeAppName}</td></tr>`,
      width: 'auto',
    }),
    style: 'padding: 22px 40px 18px 40px; border-bottom: 1px solid #f0f0f2',
    cls: 'g ln',
  });
  const card = layoutTable({
    inner:
      header +
      innerHtml +
      layoutRow({ inner: '&nbsp;', style: 'padding: 0 0 36px 0; font-size: 0; line-height: 0', cls: '' }),
    attrs:
      ' class="card" style="max-width: 560px; background-color: #ffffff; border: 1px solid #e4e4e7; border-radius: 12px"',
  });
  const footer = layoutTable({
    inner: layoutRow({
      inner: `${escapeHtml(reason)}<br>${footerLink({ label: t({ key: 'emails.footer.notificationSettings', locale }), href: `${appUrl}/settings/notifications` })} &nbsp;·&nbsp; ${footerLink({ label: t({ key: 'emails.footer.help', locale }), href: 'https://docs.moneymatter.app' })} &nbsp;·&nbsp; ${footerLink({ label: 'moneymatter.app', href: 'https://moneymatter.app' })}`,
      style: 'padding: 20px 24px 0 24px; font-size: 12px; line-height: 1.6; color: #71717a; text-align: center',
      cls: 't3',
    }),
    attrs: ' style="max-width: 560px"',
  });

  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${safeAppName}</title>
<style>
:root{color-scheme: light dark; supported-color-schemes: light dark}
body{margin:0;padding:0}
a{color:#6d4fc0}
${MOBILE_CSS}
${DARK_CSS}
</style>
</head>
<body class="bg" style="margin: 0; padding: 0; background-color: #f4f4f5; font-family: ${FONT}">
${layoutTable({
  inner: `<tr><td align="center" class="wrap" style="padding: 32px 16px 40px 16px">${card}${footer}</td></tr>`,
  attrs: ` class="bg" style="background-color: #f4f4f5; font-family: ${FONT}"`,
})}
</body>
</html>`;
};

export const heading = ({ text }: { text: string }) =>
  layoutRow({
    inner: `<h1 class="t1 h1" style="margin: 0; font-size: 24px; line-height: 1.3; font-weight: 700; color: #18181b; letter-spacing: -0.3px">${escapeHtml(text)}</h1>`,
    style: 'padding: 32px 40px 0 40px',
  });

export const paragraph = ({ pad = '12px 40px 0 40px', ...content }: Content & { pad?: string }) =>
  layoutRow({
    inner: `<p class="t2" style="margin: 0; font-size: 15px; line-height: 1.6; color: #3f3f46">${renderContent(content)}</p>`,
    style: `padding: ${pad}`,
  });

export const buttonLink = ({ label, href }: { label: string; href: string }) =>
  layoutTable({
    inner: `<tr><td style="background-color: ${BRAND_COLOR}; border-radius: 8px; mso-padding-alt: 12px 22px"><a href="${escapeHtml(href)}" style="display: inline-block; padding: 12px 22px; font-size: 15px; font-weight: 600; color: #ffffff; text-decoration: none">${escapeHtml(label)}</a></td></tr>`,
    width: 'auto',
  });

export const button = ({ label, href, pad = '28px 40px 0 40px' }: { label: string; href: string; pad?: string }) =>
  layoutRow({ inner: buttonLink({ label, href }), style: `padding: ${pad}` });

export const smallPrint = ({ pad = '20px 40px 0 40px', ...content }: Content & { pad?: string }) =>
  layoutRow({
    inner: `<p class="t3" style="margin: 0; font-size: 13px; line-height: 1.6; color: #71717a">${renderContent(content)}</p>`,
    style: `padding: ${pad}`,
  });

export const textLink = ({ label, href, bold = false }: { label: string; href: string; bold?: boolean }) =>
  `<a href="${escapeHtml(href)}" class="lk" style="color: #6d4fc0${bold ? '; font-weight: 600' : ''}">${escapeHtml(label)}</a>`;

export const callout = ({ lead, ...content }: Content & { lead: string }) =>
  layoutRow({
    inner: layoutTable({
      inner: layoutRow({
        inner: `<strong class="t1" style="color: #18181b">${escapeHtml(lead)}</strong> ${renderContent(content)}`,
        style:
          'background-color: #fafafa; border: 1px solid #e4e4e7; border-radius: 8px; padding: 14px 16px; font-size: 14px; line-height: 1.5; color: #3f3f46',
        cls: 'box t2',
      }),
    }),
    style: 'padding: 24px 40px 0 40px',
  });

export const detailsTable = ({ rows }: { rows: { label: string; value: string; sub?: string | null }[] }) =>
  layoutRow({
    inner: layoutTable({
      inner: rows
        .map(
          ({ label, value, sub }) =>
            `<tr><td class="t3 ln" style="padding: 12px 0; border-bottom: 1px solid #f0f0f2; font-size: 14px; color: #71717a; vertical-align: top">${escapeHtml(label)}</td><td class="t1 ln" style="padding: 12px 0; border-bottom: 1px solid #f0f0f2; font-size: 15px; color: #18181b; text-align: right; font-weight: 600">${escapeHtml(value)}${sub ? `<div class="t3" style="font-size: 13px; font-weight: 400; color: #71717a; padding-top: 2px">${escapeHtml(sub)}</div>` : ''}</td></tr>`,
        )
        .join(''),
    }),
    style: 'padding: 20px 40px 0 40px',
  });

export const linkFallback = ({ url }: { url: string }) =>
  smallPrint({
    html: `Button not working? Paste this link into your browser:<br><a href="${escapeHtml(url)}" class="lk" style="color: #6d4fc0; word-break: break-all">${escapeHtml(url)}</a>`,
    pad: '24px 40px 0 40px',
  });

/** '13 Dec 2027', read in UTC. */
export const formatEmailDate = ({ date }: { date: Date }) =>
  `${date.getUTCDate()} ${date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${date.getUTCFullYear()}`;

export const firstWord = ({ text }: { text: string }) => text.trim().split(/\s+/)[0] || text;

type AlertItem = { heading: string; text: string; caption?: string; value?: string };

/** Alert digest rows: `loss` shows `value` in red, `neutral` in the body colour. Escapes every value. */
export const buildAlertEmail = ({
  title,
  items,
  tone,
  link,
  cta,
  reason,
  locale,
}: {
  title: string;
  items: AlertItem[];
  tone: 'loss' | 'neutral';
  link: string;
  cta: string;
  reason: string;
  locale: string;
}): string => {
  const cell = 'padding: 14px 0; border-bottom: 1px solid #f0f0f2; vertical-align: top';
  const line = ({ cls, size, color, text }: { cls: string; size: number; color: string; text: string }) =>
    `<div class="${cls}" style="font-size: ${size}px; color: ${color}; padding-top: 2px">${escapeHtml(text)}</div>`;
  const rows = items
    .map(({ heading: itemHeading, text, caption, value }) => {
      const details =
        (tone === 'loss'
          ? line({ cls: 't3', size: 13, color: '#71717a', text })
          : line({ cls: 't2', size: 14, color: '#3f3f46', text })) +
        (caption ? line({ cls: 't3', size: 13, color: '#71717a', text: caption }) : '');
      const valueCell = value
        ? `<td class="ln ${tone === 'loss' ? 'red' : 't1'}" style="${cell}; text-align: right; font-size: 15px; font-weight: 700; color: ${tone === 'loss' ? '#b91c1c' : '#18181b'}">${escapeHtml(value)}</td>`
        : '';
      return `<tr><td class="ln" style="${cell}"><div class="t1" style="font-size: 15px; font-weight: 600; color: #18181b">${escapeHtml(itemHeading)}</div>${details}</td>${valueCell}</tr>`;
    })
    .join('');

  return buildEmailShell({
    innerHtml:
      heading({ text: title }) +
      layoutRow({ inner: layoutTable({ inner: rows }), style: 'padding: 12px 40px 0 40px' }) +
      button({ label: cta, href: link }),
    reason,
    locale,
  });
};
