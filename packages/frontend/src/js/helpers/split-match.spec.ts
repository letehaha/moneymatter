import { describe, expect, it } from 'vitest';

import { splitMatch } from './split-match';

describe('splitMatch', () => {
  it('splits around a case-insensitive match and keeps the original casing', () => {
    expect(splitMatch({ text: 'US Dollar', query: 'dol' })).toEqual({ before: 'US ', match: 'Dol', after: 'lar' });
  });

  it('matches at the start and the end', () => {
    expect(splitMatch({ text: 'USDT', query: 'us' })).toEqual({ before: '', match: 'US', after: 'DT' });
    expect(splitMatch({ text: 'USDT', query: 'dt' })).toEqual({ before: 'US', match: 'DT', after: '' });
  });

  it('marks only the first occurrence', () => {
    expect(splitMatch({ text: 'Peso Uruguayo', query: 'u' })).toEqual({
      before: 'Peso ',
      match: 'U',
      after: 'ruguayo',
    });
  });

  it('returns the whole text unmatched for an empty query or no match', () => {
    expect(splitMatch({ text: 'Euro', query: '' })).toEqual({ before: 'Euro', match: '', after: '' });
    expect(splitMatch({ text: 'Euro', query: 'zl' })).toEqual({ before: 'Euro', match: '', after: '' });
  });
});
