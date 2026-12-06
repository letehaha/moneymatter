import { describe, expect, it } from 'vitest';

import { type LinkPrincipalRow, estimateLinkPrincipals, estimateLoanPrincipal } from './principal-estimate';

describe('estimateLoanPrincipal', () => {
  const base = { outstanding: 12000, plannedPayment: 500, interestRate: 12, decimals: 2 };

  it('subtracts one month of interest from the planned payment', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 1000 })).toBe(380);
  });

  it('caps the estimate at the payment amount', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 300 })).toBe(300);
  });

  it('caps the estimate at what is still owed', () => {
    expect(estimateLoanPrincipal({ ...base, outstanding: 50, amount: 1000 })).toBe(50);
  });

  it('returns null without a planned payment', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 1000, plannedPayment: null })).toBeNull();
  });

  it('takes the whole planned payment as principal on a 0% loan', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 1000, interestRate: 0 })).toBe(500);
  });

  it('returns null when the interest eats the whole planned payment', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 1000, plannedPayment: 120 })).toBeNull();
  });
});

describe('estimateLinkPrincipals', () => {
  const base = {
    balanceHistory: [
      { date: '2026-02-10', amount: -11000 },
      { date: '2026-01-01', amount: -12000 },
    ],
    balanceAnchorDate: '2026-01-01',
    plannedPayment: 500,
    interestRate: 12,
    decimals: 2,
  };
  const rows = ({ janPrincipal = null }: { janPrincipal?: number | null } = {}): LinkPrincipalRow[] => [
    { id: 'feb', date: '2026-02-15', amount: 500, principal: null },
    { id: 'jan', date: '2026-01-15', amount: 500, principal: janPrincipal },
    { id: 'pre', date: '2025-12-15', amount: 500, principal: 400 },
  ];

  it('uses the balance on or before each row day and skips rows before the anchor', () => {
    expect(estimateLinkPrincipals({ ...base, rows: rows() })).toEqual({ jan: 380, feb: 390 });
  });

  it('lowers later outstanding by principals entered on earlier rows', () => {
    expect(estimateLinkPrincipals({ ...base, rows: rows({ janPrincipal: 1000 }) })).toEqual({ jan: 380, feb: 400 });
  });

  it('counts each estimate for the rows after it when applying them all', () => {
    expect(estimateLinkPrincipals({ ...base, rows: rows({ janPrincipal: 1000 }), applyEstimates: true })).toEqual({
      jan: 380,
      feb: 393.8,
    });
  });

  it('estimates the full amount of each row on or after the anchor without a planned payment', () => {
    expect(estimateLinkPrincipals({ ...base, rows: rows(), plannedPayment: null })).toEqual({ jan: 500, feb: 500 });
  });

  it('returns nothing without a balance history', () => {
    expect(estimateLinkPrincipals({ ...base, rows: rows(), balanceHistory: [] })).toEqual({});
  });
});
