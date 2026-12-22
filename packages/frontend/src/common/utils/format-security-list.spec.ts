import { describe, expect, it } from 'vitest';

import { formatSecurityList } from './format-security-list';

const securities = [
  { securityId: 'id-1', symbol: 'AAPL', name: 'Apple' },
  { securityId: 'id-2', symbol: null, name: 'Some Fund' },
  { securityId: 'id-3', symbol: null, name: null },
  { securityId: 'id-4', symbol: 'VOO', name: null },
];

describe('formatSecurityList', () => {
  it('lists every security up to the limit, by symbol, then name, then id', () => {
    expect(formatSecurityList({ securities: securities.slice(0, 3), max: 3 })).toEqual({
      label: 'AAPL, Some Fund, id-3',
      hiddenCount: 0,
    });
  });

  it('counts the securities it leaves out', () => {
    expect(formatSecurityList({ securities, max: 3 })).toEqual({ label: 'AAPL, Some Fund, id-3', hiddenCount: 1 });
  });
});
