import { describe, expect, it } from 'vitest';

import {
  type LinkPrincipalRow,
  estimateLinkInterests,
  estimateLinkPrincipals,
  estimateLoanInterest,
  estimateLoanPrincipal,
} from './loan-principal-estimate';

describe('estimateLoanPrincipal', () => {
  const base = { outstanding: 12000, plannedPayment: 500, interestRate: 12, decimals: 2 };

  it('subtracts one month of interest from the planned payment', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 500 })).toBe(380);
  });

  it('counts anything paid above the plan as principal', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 1000 })).toBe(880);
  });

  it('caps the estimate at the payment amount', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 300 })).toBe(300);
  });

  it('caps the estimate at what is still owed', () => {
    expect(estimateLoanPrincipal({ ...base, outstanding: 50, amount: 500 })).toBe(50);
  });

  it('returns null without a planned payment', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 500, plannedPayment: null })).toBeNull();
  });

  it('takes the whole planned payment as principal on a 0% loan', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 500, interestRate: 0 })).toBe(500);
  });

  it('returns null when the interest eats the whole planned payment', () => {
    expect(estimateLoanPrincipal({ ...base, amount: 120, plannedPayment: 120 })).toBeNull();
  });
});

describe('estimateLoanPrincipal and estimateLoanInterest with a fixed principal', () => {
  // One month at 2.9% on 1,108,900 is 2,679.84.
  const base = { outstanding: 1_108_900, plannedPayment: null, fixedPrincipal: 6000, interestRate: 2.9, decimals: 2 };
  const split = ({
    amount,
    interestRate = base.interestRate,
    outstanding = base.outstanding,
  }: {
    amount: number;
    interestRate?: number;
    outstanding?: number;
  }) => {
    const principal = estimateLoanPrincipal({ ...base, amount, interestRate, outstanding });
    const interest =
      principal == null ? null : estimateLoanInterest({ ...base, amount, principal, interestRate, outstanding });
    return { principal, interest };
  };

  it('pays the fixed principal on a regular payment and the whole rest as interest', () => {
    expect(split({ amount: 8456 })).toEqual({ principal: 6000, interest: 2456 });
    // Up to fixed + 2 × interest still reads as regular.
    expect(split({ amount: 11_359.68 })).toEqual({ principal: 6000, interest: 5359.68 });
    // Final payment: the principal caps at what is left; one month at 2.9% on 4,900 is 11.84.
    expect(split({ amount: 4911.84, outstanding: 4900 })).toEqual({ principal: 4900, interest: 11.84 });
  });

  it('reads a payment far above the fixed principal as an overpayment carrying one month of interest', () => {
    expect(split({ amount: 50_000 })).toEqual({ principal: 47_320.16, interest: 2679.84 });
    expect(split({ amount: 11_359.69 })).toEqual({ principal: 8679.85, interest: 2679.84 });
  });

  it('caps the principal at a payment below the fixed principal and leaves no interest', () => {
    expect(split({ amount: 5000 })).toEqual({ principal: 5000, interest: null });
  });

  it('puts the whole payment into principal on a 0% loan', () => {
    expect(split({ amount: 8456, interestRate: 0 })).toEqual({ principal: 8456, interest: null });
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

  it('estimates from the fixed principal without a planned payment', () => {
    expect(estimateLinkPrincipals({ ...base, rows: rows(), plannedPayment: null, fixedPrincipal: 300 })).toEqual({
      jan: 300,
      feb: 300,
    });
  });

  it('returns nothing without a balance history', () => {
    expect(estimateLinkPrincipals({ ...base, rows: rows(), balanceHistory: [] })).toEqual({});
  });
});

describe('estimateLoanInterest', () => {
  const base = { outstanding: 12000, interestRate: 12, decimals: 2 };

  it('takes one month of interest on the outstanding', () => {
    expect(estimateLoanInterest({ ...base, amount: 500, principal: 300 })).toBe(120);
  });

  it('caps the interest at what the payment leaves above the principal', () => {
    expect(estimateLoanInterest({ ...base, amount: 500, principal: 450 })).toBe(50);
  });

  it('returns null when the principal takes the whole payment', () => {
    expect(estimateLoanInterest({ ...base, amount: 500, principal: 500 })).toBeNull();
  });

  it('returns 0 on a 0% loan and null without a valid APR', () => {
    expect(estimateLoanInterest({ ...base, amount: 500, principal: 300, interestRate: 0 })).toBe(0);
    expect(estimateLoanInterest({ ...base, amount: 500, principal: 300, interestRate: Number.NaN })).toBeNull();
  });
});

describe('estimateLinkInterests', () => {
  const base = {
    balanceHistory: [
      { date: '2026-02-10', amount: -11000 },
      { date: '2026-01-01', amount: -12000 },
    ],
    balanceAnchorDate: '2026-01-01',
    interestRate: 12,
    decimals: 2,
  };
  const row = (overrides: Partial<LinkPrincipalRow> & { id: string; date: string }): LinkPrincipalRow => ({
    amount: 500,
    principal: 300,
    ...overrides,
  });

  it('uses the balance on each row day less earlier principals, skipping rows without a principal or before the anchor', () => {
    const rows = [
      row({ id: 'early', date: '2025-12-20' }),
      row({ id: 'jan', date: '2026-01-15' }),
      row({ id: 'feb', date: '2026-02-15', principal: 400 }),
      row({ id: 'empty', date: '2026-02-20', principal: null }),
    ];

    expect(estimateLinkInterests({ ...base, rows })).toEqual({ jan: 120, feb: 100 });
  });

  it('lowers a later row interest by principals entered on earlier rows', () => {
    const rows = [
      row({ id: 'jan', date: '2026-01-15', principal: 1000, amount: 1200 }),
      row({ id: 'feb', date: '2026-02-15' }),
    ];

    expect(estimateLinkInterests({ ...base, rows })).toEqual({ jan: 120, feb: 100 });
  });

  it('takes the whole rest of a regular payment as interest with a fixed principal', () => {
    expect(
      estimateLinkInterests({ ...base, fixedPrincipal: 300, rows: [row({ id: 'jan', date: '2026-01-15' })] }),
    ).toEqual({ jan: 200 });
  });

  it('returns nothing without a balance history', () => {
    expect(
      estimateLinkInterests({ ...base, balanceHistory: [], rows: [row({ id: 'a', date: '2026-01-15' })] }),
    ).toEqual({});
  });
});
