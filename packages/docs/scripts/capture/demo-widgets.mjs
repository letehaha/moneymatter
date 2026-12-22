// Snapshots the dashboard widgets of the landing demo section into landing/public/img/landing/home/demo-widgets.json:
// each widget's DOM in both themes, its grid position, and the CSS rules those widgets use.
// Usage: node demo-widgets.mjs   (run `npm run screenshots:seed` first)
import { existsSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { APP, STATE, api, bothThemes, run } from './helper.mjs';
import { ENTITLEMENTS, mockEntitlements } from './mocks.mjs';

const OUT = new URL('../../../landing/public/img/landing/home/demo-widgets.json', import.meta.url).pathname;

// The two 6-column halves never share a widget, so the landing can show the left half alone on a phone.
export const DEMO_LAYOUT = [
  { widgetId: 'net-worth', x: 0, y: 0, w: 3, h: 4 },
  { widgetId: 'cash-accounts', x: 3, y: 0, w: 3, h: 4 },
  { widgetId: 'assets-liabilities', x: 6, y: 0, w: 3, h: 4 },
  { widgetId: 'spending-pace', x: 9, y: 0, w: 3, h: 4 },
  { widgetId: 'balance-trend', x: 0, y: 4, w: 6, h: 6 },
  { widgetId: 'cash-flow', x: 6, y: 4, w: 3, h: 6 },
  { widgetId: 'spending-categories', x: 9, y: 4, w: 3, h: 6 },
  { widgetId: 'trackers', x: 0, y: 10, w: 3, h: 5 },
  { widgetId: 'goals', x: 3, y: 10, w: 3, h: 5 },
  { widgetId: 'latest-records', x: 6, y: 10, w: 3, h: 5 },
  { widgetId: 'fire-progress', x: 9, y: 10, w: 3, h: 5 },
];

/** Runs `steps` on /dashboard with DEMO_LAYOUT, then puts the user's own dashboard back. */
export async function withDemoLayout({ page, steps }) {
  await page.goto(APP + '/dashboard');
  const call = async ({ method = 'GET', body }) => {
    const { status, json } = await api({ page, method, path: '/user/settings', body });
    if (status >= 300) throw new Error(`${method} /user/settings → ${status}`);
    return json.response;
  };
  const saved = (await call({})).dashboard;
  const save = (dashboard) => call({ method: 'PATCH', body: { dashboard } });
  await page.evaluate(() =>
    Object.keys(localStorage).forEach((k) => k.startsWith('dashboard-') && localStorage.removeItem(k)),
  );
  await save({ widgets: DEMO_LAYOUT, density: 'standard', freePlacement: false });
  try {
    await page.goto(APP + '/dashboard');
    await page.locator(`[data-widget-id="${DEMO_LAYOUT.at(-1).widgetId}"]`).waitFor({ timeout: 20_000 });
    // A whole past month in which the seeded showcase saved money (August, from a December seed); DEMO_MONTHS_BACK overrides.
    const previousMonth = await page
      .getByRole('button', { name: 'Current month' })
      .locator('xpath=preceding-sibling::button[1]')
      .elementHandle();
    for (let i = 0; i < Number(process.env.DEMO_MONTHS_BACK ?? 4); i++) {
      await previousMonth.click();
      await page.waitForTimeout(600);
    }
    await page.waitForTimeout(4000);
    return await steps();
  } finally {
    // The PATCH deep-merges, so every key the demo set is written back; no widgets means the app default.
    await save({
      widgets: saved?.widgets ?? [],
      density: saved?.density ?? 'standard',
      freePlacement: saved?.freePlacement ?? false,
    });
  }
}

const serialize = ({ page }) =>
  page.evaluate(async () => {
    const slots = [...document.querySelectorAll('[data-widget-id]')];
    const origin = slots[0].offsetParent.getBoundingClientRect();
    const toDataUrl = async (src) => {
      const response = await fetch(src);
      if (!response.ok) throw new Error(`${src} responded ${response.status}`);
      const blob = await response.blob();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    };
    return Promise.all(
      slots.map(async (slot) => {
        const body = slot.querySelector(':scope > div');
        const clone = body.cloneNode(true);
        const bottom = slot.getBoundingClientRect().bottom;
        const originals = [...body.querySelectorAll('*')];
        [...clone.querySelectorAll('*')]
          .filter((_, i) => originals[i].getBoundingClientRect().top >= bottom)
          .forEach((el) => el.remove());
        const comments = document.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
        const dropped = [];
        while (comments.nextNode()) dropped.push(comments.currentNode);
        dropped.forEach((node) => node.remove());
        for (const img of clone.querySelectorAll('img')) {
          if (!img.src.startsWith('data:')) img.src = await toDataUrl(img.src);
          img.removeAttribute('srcset');
        }
        const rect = slot.getBoundingClientRect();
        return {
          id: slot.dataset.widgetId,
          title: slot.querySelector('h3')?.textContent.trim() ?? slot.dataset.widgetId,
          x: Math.round(rect.left - origin.left),
          y: Math.round(rect.top - origin.top),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          html: clone.innerHTML,
        };
      }),
    );
  });

// Keeps only the rules that match something inside a widget, plus theme variables, dark-mode and global rules.
// Font faces point at dev-server paths; the landing loads Manrope itself.
const collectCss = ({ page }) =>
  page.evaluate(() => {
    const roots = [...document.querySelectorAll('[data-widget-id] > div')];
    const ALWAYS = /:root|:host|\.dark|(^|[\s,>(])\*|^html|^body/;
    // Each selector of a list on its own: one bare pseudo-element (`::file-selector-button`) would
    // otherwise leave an invalid list and drop resets like preflight's transparent button background.
    const topLevelParts = (selector) => {
      const parts = [''];
      let depth = 0;
      for (const ch of selector) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) parts.push('');
        else parts[parts.length - 1] += ch;
      }
      return parts;
    };
    const matches = (selector) => {
      if (ALWAYS.test(selector)) return true;
      return topLevelParts(selector).some((part) => {
        const plain = part.replace(/(?<!\\)::?[a-zA-Z-]+(?![\w(-])/g, '').trim();
        if (!plain) return false;
        try {
          return roots.some((root) => root.matches(plain) || root.querySelector(plain));
        } catch {
          // Stripping can leave `:not()` from `:not(:last-child)`; an untestable rule is kept, not dropped.
          return true;
        }
      });
    };
    const properties = [];
    const walk = (rules) =>
      [...rules]
        .map((rule) => {
          if (rule instanceof CSSPropertyRule) {
            properties.push(rule.cssText);
            return '';
          }
          if (rule instanceof CSSFontFaceRule) return '';
          if (rule instanceof CSSStyleRule) return matches(rule.selectorText) ? rule.cssText : '';
          if (rule instanceof CSSGroupingRule) {
            const inner = walk(rule.cssRules);
            return inner ? `${rule.cssText.slice(0, rule.cssText.indexOf('{'))}{\n${inner}\n}` : '';
          }
          return rule.cssText;
        })
        .filter(Boolean)
        .join('\n');
    const css = [...document.styleSheets]
      .map((sheet) => {
        try {
          return walk(sheet.cssRules);
        } catch {
          return '';
        }
      })
      .join('\n');
    return { css, properties: [...new Set(properties)] };
  });

async function main() {
  if (!existsSync(STATE)) throw new Error('run npm run screenshots:seed first');
  await run({
    width: 1440,
    height: 1400,
    steps: async ({ ctx, page }) => {
      await ctx.addInitScript(() => localStorage.setItem('sidebar:collapsed', 'true'));
      await mockEntitlements({ page, entitlements: ENTITLEMENTS.activePlusYearly() });
      await withDemoLayout({
        page,
        steps: async () => {
          const themes = {};
          let styles;
          await bothThemes({
            page,
            capture: async ({ dark }) => {
              await page.waitForTimeout(1500);
              themes[dark ? 'dark' : 'light'] = await serialize({ page });
              if (!dark) styles = await collectCss({ page });
            },
          });
          const cards = themes.light.map(({ html, ...card }, i) => ({
            ...card,
            light: html,
            dark: themes.dark[i].html,
          }));
          if (cards.map(({ id }) => id).join() !== DEMO_LAYOUT.map(({ widgetId }) => widgetId).join()) {
            throw new Error(`captured ${cards.map(({ id }) => id).join(', ')}, expected every DEMO_LAYOUT widget`);
          }
          const json = JSON.stringify({ ...styles, cards });
          writeFileSync(OUT, json);
          console.log(`${OUT}: ${Math.round(json.length / 1024)} KB`);
        },
      });
    },
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
