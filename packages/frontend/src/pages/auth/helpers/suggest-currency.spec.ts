import { describe, expect, it } from 'vitest';

import { suggestCurrency } from './suggest-currency';

const AVAILABLE = ['USD', 'EUR', 'UAH', 'PLN', 'GBP'];

describe('suggestCurrency', () => {
  it('maps a locale region to its currency', () => {
    expect(suggestCurrency({ locales: ['en-GB'], available: AVAILABLE })).toEqual({ code: 'GBP', source: 'language' });
    expect(suggestCurrency({ locales: ['de-AT'], available: AVAILABLE })?.code).toBe('EUR');
  });

  it('infers the region of a bare language tag', () => {
    expect(suggestCurrency({ locales: ['uk'], available: AVAILABLE })?.code).toBe('UAH');
  });

  it('skips locales whose currency the app does not offer', () => {
    expect(suggestCurrency({ locales: ['ja-JP', 'pl-PL'], available: AVAILABLE })?.code).toBe('PLN');
  });

  it('prefers the time zone over the browser language', () => {
    expect(suggestCurrency({ locales: ['en-US'], timeZone: 'Europe/Warsaw', available: AVAILABLE })).toEqual({
      code: 'PLN',
      source: 'timeZone',
    });
    expect(suggestCurrency({ locales: ['pl-PL'], timeZone: 'Europe/Warsaw', available: AVAILABLE })).toEqual({
      code: 'PLN',
      source: 'timeZoneAndLanguage',
    });
  });

  it('falls back to the language when the time zone is unknown or not offered', () => {
    expect(suggestCurrency({ locales: ['en-GB'], timeZone: 'Asia/Tokyo', available: AVAILABLE })?.source).toBe(
      'language',
    );
    expect(suggestCurrency({ locales: ['en-GB'], timeZone: 'Mars/Base', available: AVAILABLE })?.code).toBe('GBP');
  });

  it('falls back to USD, then to the first available currency', () => {
    expect(suggestCurrency({ locales: ['xx', 'ja-JP'], available: AVAILABLE })).toEqual({
      code: 'USD',
      source: 'fallback',
    });
    expect(suggestCurrency({ locales: [], available: ['EUR'] })?.code).toBe('EUR');
    expect(suggestCurrency({ locales: [], available: [] })).toBeNull();
  });
});
