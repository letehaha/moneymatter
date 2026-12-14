import { describe, expect, it } from 'vitest';

import { isSameTimezone } from './timezone';

describe('isSameTimezone', () => {
  it('treats link names of one zone as equal', () => {
    expect(isSameTimezone({ a: 'Europe/Kiev', b: 'Europe/Kyiv' })).toBe(true);
  });

  it('tells different zones apart', () => {
    expect(isSameTimezone({ a: 'Europe/Kyiv', b: 'Europe/Warsaw' })).toBe(false);
  });

  it('compares unknown names literally', () => {
    expect(isSameTimezone({ a: 'Not/AZone', b: 'Not/AZone' })).toBe(true);
    expect(isSameTimezone({ a: 'Not/AZone', b: 'UTC' })).toBe(false);
  });
});
