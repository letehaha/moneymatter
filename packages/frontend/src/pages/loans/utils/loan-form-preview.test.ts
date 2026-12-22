import { describe, expect, it } from 'vitest';

import { computePaidOffPercent, computePaymentSplit } from './loan-form-preview';

describe('computePaidOffPercent', () => {
  it('is the repaid share of the principal', () => {
    expect(computePaidOffPercent({ principal: 250_000, balance: 212_500 })).toBe(15);
  });

  it('clamps a balance above the principal to 0', () => {
    expect(computePaidOffPercent({ principal: 1_000, balance: 1_200 })).toBe(0);
  });

  it('is null when an amount is missing', () => {
    expect(computePaidOffPercent({ principal: null, balance: 100 })).toBeNull();
    expect(computePaidOffPercent({ principal: 0, balance: 0 })).toBeNull();
    expect(computePaidOffPercent({ principal: 1_000, balance: null })).toBeNull();
  });

  it('is 100 once the balance reaches 0', () => {
    expect(computePaidOffPercent({ principal: 1_000, balance: 0 })).toBe(100);
  });

  it('is null for a negative amount', () => {
    expect(computePaidOffPercent({ principal: -1_000, balance: 500 })).toBeNull();
    expect(computePaidOffPercent({ principal: 1_000, balance: -1 })).toBeNull();
  });
});

describe('computePaymentSplit', () => {
  it('splits a payment into this month’s interest and the rest as principal', () => {
    expect(computePaymentSplit({ balance: 212_400, interestRate: 4.5, payment: 1_400, decimals: 2 })).toEqual({
      interest: 796.5,
      principal: 603.5,
    });
  });

  it('caps the interest at the payment', () => {
    expect(computePaymentSplit({ balance: 100_000, interestRate: 12, payment: 500, decimals: 2 })).toEqual({
      interest: 500,
      principal: 0,
    });
  });

  it('puts the whole payment to principal at a 0% rate', () => {
    expect(computePaymentSplit({ balance: 50_000, interestRate: 0, payment: 1_234.56, decimals: 2 })).toEqual({
      interest: 0,
      principal: 1_234.56,
    });
  });

  it('takes the fixed principal, capped at the balance, plus the month interest', () => {
    const base = { interestRate: 2.9, payment: 0, fixedPrincipal: 6_000, decimals: 2 };
    expect(computePaymentSplit({ ...base, balance: 1_108_900 })).toEqual({ interest: 2_679.84, principal: 6_000 });
    expect(computePaymentSplit({ ...base, balance: 4_900 })).toEqual({ interest: 11.84, principal: 4_900 });
  });

  it('rounds to whole units for a currency without decimals', () => {
    // 1,000,000 * 5% / 12 = 4166.67, rounded to 4167.
    expect(computePaymentSplit({ balance: 1_000_000, interestRate: 5, payment: 10_000, decimals: 0 })).toEqual({
      interest: 4_167,
      principal: 5_833,
    });
  });
});
