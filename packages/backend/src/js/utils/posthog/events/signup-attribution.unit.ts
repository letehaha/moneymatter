import { parseSignupAttribution } from '@bt/shared/signup-attribution';
import { describe, expect, it } from '@jest/globals';

describe('parseSignupAttribution', () => {
  it('keeps known string fields', () => {
    const raw = JSON.stringify({ referrer_domain: 'www.google.com', utm_source: 'google', landing_path: '/' });

    expect(parseSignupAttribution({ raw })).toEqual({
      referrer_domain: 'www.google.com',
      utm_source: 'google',
      landing_path: '/',
    });
  });

  it('drops unknown keys, non-strings and over-long values', () => {
    const raw = JSON.stringify({ utm_source: 'x'.repeat(500), utm_medium: 42, email: 'a@b.c', $set: { plan: 'plus' } });

    expect(parseSignupAttribution({ raw })).toEqual({ utm_source: 'x'.repeat(200) });
  });

  it.each([null, undefined, '', 'not json', '"a string"', 'null'])('returns nothing for %p', (raw) => {
    expect(parseSignupAttribution({ raw })).toEqual({});
  });
});
