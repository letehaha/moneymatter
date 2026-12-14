import { excerptAroundMatch, getSearchTerms, matchSettings, splitByTerms } from './match-settings';

const items = [
  { id: 'transfers', label: 'Match transfers with manual accounts', description: 'Link a synced bank transaction.' },
  { id: 'schedule', label: 'Bank sync schedule', description: 'Accounts sync at these times.' },
  { id: 'resync', label: 'Force resync', description: '' },
  { id: 'theme', label: 'Color mode', description: 'Light, dark or system.' },
  { id: 'sync-now', label: 'Sync now', description: '' },
];

describe('matchSettings', () => {
  it('returns nothing for an empty or blank query', () => {
    expect(matchSettings({ items, query: '' })).toEqual([]);
    expect(matchSettings({ items, query: '   ' })).toEqual([]);
  });

  it('ranks label prefix, then word start, then substring, then description matches', () => {
    const ids = matchSettings({ items, query: 'sync' }).map(({ item }) => item.id);
    expect(ids).toEqual(['sync-now', 'schedule', 'resync', 'transfers']);
  });

  it('puts label matches before description matches', () => {
    expect(matchSettings({ items, query: 'bank' }).map(({ item }) => item.id)).toEqual(['schedule', 'transfers']);
  });

  it('is case-insensitive', () => {
    expect(matchSettings({ items, query: 'COLOR' }).map(({ item }) => item.id)).toEqual(['theme']);
  });

  it('requires every term, in any order, across label and description', () => {
    const matches = matchSettings({ items, query: 'schedule bank' });
    expect(matches.map(({ item }) => item.id)).toEqual(['schedule']);
    expect(matches[0]!.matchedIn).toBe('label');

    const mixed = matchSettings({ items, query: 'color dark' });
    expect(mixed.map(({ item }) => item.id)).toEqual(['theme']);
    expect(mixed[0]!.matchedIn).toBe('description');

    expect(matchSettings({ items, query: 'color sync' })).toEqual([]);
  });
});

describe('splitByTerms', () => {
  it('marks every occurrence of every term', () => {
    expect(splitByTerms({ text: 'Sync and resync', terms: ['sync'] })).toEqual([
      { text: 'Sync', isMatch: true },
      { text: ' and re', isMatch: false },
      { text: 'sync', isMatch: true },
    ]);
  });

  it('merges overlapping hits', () => {
    expect(splitByTerms({ text: 'banking', terms: ['bank', 'anki'] })).toEqual([
      { text: 'banki', isMatch: true },
      { text: 'ng', isMatch: false },
    ]);
  });

  it('returns the whole text when nothing matches', () => {
    expect(splitByTerms({ text: 'Theme', terms: ['sync'] })).toEqual([{ text: 'Theme', isMatch: false }]);
  });
});

describe('excerptAroundMatch', () => {
  it('keeps a text whose match is near the start', () => {
    expect(excerptAroundMatch({ text: 'Link a synced bank transaction.', terms: ['sync'] })).toBe(
      'Link a synced bank transaction.',
    );
  });

  it('cuts the start at a word boundary before a late match', () => {
    const text = 'Allow automatically detected transfers to link a synced bank transaction with one you created.';
    const excerpt = excerptAroundMatch({ text, terms: getSearchTerms({ query: 'synced' }) });
    expect(excerpt.startsWith('…')).toBe(true);
    expect(excerpt).toContain('synced bank transaction');
    expect(excerpt.length).toBeLessThan(text.length);
  });
});
