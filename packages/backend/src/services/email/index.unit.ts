import {
  buildAlertEmail,
  buildEmailShell,
  callout,
  detailsTable,
  escapeHtml,
  formatEmailDate,
  heading,
  imagePair,
  paragraph,
} from './index';

describe('escapeHtml', () => {
  it.each([
    ['&', '&amp;'],
    ['<', '&lt;'],
    ['>', '&gt;'],
    ['"', '&quot;'],
    ["'", '&#39;'],
  ])('escapes %s', (input, expected) => {
    expect(escapeHtml(input)).toBe(expected);
  });

  it('leaves plain text unchanged', () => {
    expect(escapeHtml('Hello World 123')).toBe('Hello World 123');
  });

  it('handles multiple special chars in one string', () => {
    expect(escapeHtml('<b>Hello & "World"</b>')).toBe('&lt;b&gt;Hello &amp; &quot;World&quot;&lt;/b&gt;');
  });

  it('handles empty string', () => {
    expect(escapeHtml('')).toBe('');
  });
});

describe('buildEmailShell', () => {
  const html = buildEmailShell({ innerHtml: '<tr><td>unique-content</td></tr>', reason: 'Because <you> asked.' });

  it('produces an HTML document with the content inside the card', () => {
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('</html>');
    expect(html.indexOf('unique-content')).toBeGreaterThan(html.indexOf('class="card"'));
  });

  it('shows the hosted logo and the wordmark', () => {
    expect(html).toContain('src="https://moneymatter.app/img/email/logo.png"');
    expect(html).toContain('MoneyMatter</td>');
  });

  it('supports light and dark colour schemes', () => {
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain('color-scheme: light dark');
    expect(html).toContain('@media (prefers-color-scheme: dark)');
    expect(html).toContain('[data-ogsc] .t1');
  });

  it('ends the footer with the escaped reason and the moneymatter.app link', () => {
    expect(html).toContain('Because &lt;you&gt; asked.<br>');
    expect(html).toMatch(/<a href="https:\/\/moneymatter\.app"[^>]*>moneymatter\.app<\/a><\/td>/);
  });
});

describe('builders', () => {
  it('escape their text inputs', () => {
    expect(heading({ text: '<script>' })).toContain('&lt;script&gt;');
    expect(paragraph({ text: 'a & b' })).toContain('a &amp; b');
    expect(callout({ lead: '<b>', text: '<i>' })).not.toMatch(/<b>|<i>/);
    expect(detailsTable({ rows: [{ label: 'Account', value: '<img src=x>', sub: '"q"' }] })).toContain(
      '&lt;img src=x&gt;',
    );
  });

  it('keep explicit html as is', () => {
    expect(paragraph({ html: '<a href="x">y</a>' })).toContain('<a href="x">y</a>');
  });

  it('hide the dark image from Outlook desktop', () => {
    expect(imagePair({ name: 'ai', width: 10, height: 10, alt: 'A', style: '' })).toContain(
      '<!--[if !mso]><!--><img class="di" src="https://moneymatter.app/img/email/ai-dark.png"',
    );
  });

  it('format dates in UTC', () => {
    expect(formatEmailDate({ date: new Date('2027-12-13T23:30:00Z') })).toBe('13 Dec 2027');
  });
});

const buildLossOrNeutralAlert = ({ tone, locale = 'en' }: { tone: 'loss' | 'neutral'; locale?: string }) =>
  buildAlertEmail({
    title: '1 holding crossed your loss alert',
    items: [{ heading: 'AAPL', text: 'Long-term', value: '−12%' }],
    tone,
    link: 'https://x.test',
    cta: 'Open investments',
    reason: 'Footer',
    locale,
  });

describe('buildAlertEmail', () => {
  it('marks loss values red and neutral ones not', () => {
    expect(buildLossOrNeutralAlert({ tone: 'loss' })).toContain('class="ln red"');
    expect(buildLossOrNeutralAlert({ tone: 'neutral' })).not.toContain('class="ln red"');
  });

  it('localizes the footer and document language', () => {
    const html = buildLossOrNeutralAlert({ tone: 'loss', locale: 'uk' });
    expect(html).toContain('<html lang="uk">');
    expect(html).toContain('Налаштування сповіщень');
    expect(html).not.toContain('Notification settings');
  });
});
