// Dump commit dates for the sitemap: node scripts/lastmod.mjs. Needs full git history, which the Docker build lacks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DUMP = join(ROOT, '.lastmod.json');

// Path prefixes of content rendered from outside the page's own .astro file, by page or section.
// Leave shared layout out: a header tweak must not re-date every page.
const EXTRA_SOURCES = {
  home: [
    'src/components/home/',
    'src/assets/home/',
    'src/lib/faq.ts',
    'src/lib/plans.ts',
    'src/lib/wall-transactions.ts',
  ],
  gift: ['src/components/gift-form.vue', 'src/lib/plans.ts'],
  features: ['src/lib/features.ts'],
  'alternatives/': ['src/lib/alternatives.ts'],
  alternatives: ['src/lib/alternatives.ts'],
  guides: ['src/content/guides/'],
};

// [path, commit date] pairs, newest commit first.
const dump = existsSync(DUMP) ? Object.entries(JSON.parse(readFileSync(DUMP, 'utf8'))) : [];

export const newestCommit = dump.length ? new Date(dump[0][1]) : undefined;

// Undefined without a dump: a build date would tell crawlers that every page changed.
export const lastmodOf = ({ url, locales, commits = dump }) => {
  const parts = new URL(url).pathname.split('/').filter(Boolean);
  const locale = locales.includes(parts[0]) ? parts.shift() : '';
  const page = parts.join('/') || 'home';
  const sources = [
    `src/pages/${page === 'home' ? 'index' : page}.astro`,
    `src/pages/${page}/index.astro`,
    page.startsWith('guides/')
      ? `src/content/${locale ? page.replace('/', `/${locale}/`) : page}.md`
      : `src/i18n/${locale}/${page}.json`,
    ...(EXTRA_SOURCES[page] ?? EXTRA_SOURCES[`${parts[0]}/`] ?? []),
  ];
  const dates = commits.filter(([file]) => sources.some((source) => file.startsWith(source))).map(([, date]) => date);
  return dates.length ? new Date(Math.max(...dates.map(Date.parse))).toISOString() : undefined;
};

const selfTest = () => {
  const commits = [
    ['src/components/landing-footer.astro', '2026-06-01'],
    ['src/content/guides/uk/a.md', '2026-05-01'],
    ['src/i18n/uk/gift.json', '2026-04-01'],
    ['src/lib/alternatives.ts', '2026-03-01'],
    ['src/content/guides/a.md', '2026-02-01'],
    ['src/pages/gift.astro', '2026-01-01'],
    ['src/pages/alternatives/b.astro', '2026-01-01'],
  ];
  const expected = {
    '/gift': '2026-01-01',
    '/uk/gift': '2026-04-01',
    '/guides/a': '2026-02-01',
    '/uk/guides/a': '2026-05-01',
    '/alternatives/b': '2026-03-01',
    '/unknown': undefined,
  };
  for (const [path, date] of Object.entries(expected))
    assert.equal(lastmodOf({ url: `https://x.dev${path}`, locales: ['uk'], commits })?.slice(0, 10), date, path);
  for (const source of Object.values(EXTRA_SOURCES).flat()) assert(existsSync(join(ROOT, source)), `Missing ${source}`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  selfTest();
  const git = ({ args }) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 ** 28 });
  // A shallow clone reports the newest commit's date for every file.
  assert.equal(git({ args: ['rev-parse', '--is-shallow-repository'] }).trim(), 'false', 'Needs full git history');

  const log = git({ args: ['log', '--format=@%cI', '--name-only', '--relative', '--', 'src'] });
  const dates = {};
  let date;
  for (const line of log.split('\n')) {
    if (line.startsWith('@')) date = line.slice(1);
    else if (line) dates[line] ??= date;
  }
  assert(Object.keys(dates).length, 'No commits found');
  writeFileSync(DUMP, JSON.stringify(dates));
  console.log(`Dated ${Object.keys(dates).length} files`);
}
