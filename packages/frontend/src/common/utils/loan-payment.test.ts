import { describe, expect, it } from 'vitest';

import {
  getMaxLoanPayment,
  getNextMonthlyPayment,
  hasUnequalLoanLegs,
  isLoanOverpayment,
  isLoanPaymentPreAnchor,
} from './loan-payment';

describe('getNextMonthlyPayment', () => {
  it('adds the month interest to the capped fixed principal and falls back to the planned payment', () => {
    const next = ({
      plannedPayment = null,
      fixedPrincipal = null,
      monthlyInterest = 2679.84,
      monthlyPrincipal = 6000,
    }: {
      plannedPayment?: number | null;
      fixedPrincipal?: number | null;
      monthlyInterest?: number;
      monthlyPrincipal?: number | null;
    }) =>
      getNextMonthlyPayment({
        currencyCode: 'USD',
        loanDetails: { plannedPayment, fixedPrincipal },
        projection: { monthlyInterest, monthlyPrincipal },
      });

    expect(next({ plannedPayment: 9000, fixedPrincipal: 6000 })).toBe(8679.84);
    expect(next({ fixedPrincipal: 6000, monthlyPrincipal: null })).toBe(8679.84);
    // Final month: the backend caps the principal at the 4900 balance left.
    expect(next({ fixedPrincipal: 6000, monthlyInterest: 11.84, monthlyPrincipal: 4900 })).toBe(4911.84);
    expect(next({ plannedPayment: 9000 })).toBe(9000);
    expect(next({})).toBeNull();
  });
});

describe('getMaxLoanPayment', () => {
  it('returns the magnitude of a negative (owed) loan balance', () => {
    expect(getMaxLoanPayment({ loanCurrentBalance: -49000 })).toBe(49000);
  });

  it('credits an existing payment leg back into the allowance when editing', () => {
    // $49,000 owed + $1,000 existing leg = $50,000 cap, so raising to it isn't a false overpay.
    expect(getMaxLoanPayment({ loanCurrentBalance: -49000, existingLegAmount: 1000 })).toBe(50000);
  });

  it('treats a missing existing leg as zero', () => {
    expect(getMaxLoanPayment({ loanCurrentBalance: -250 })).toBe(250);
  });
});

describe('isLoanOverpayment', () => {
  it('is false when the amount is below the cap', () => {
    expect(isLoanOverpayment({ amount: 1000, maxPayment: 49000, decimals: 2 })).toBe(false);
  });

  it('is false for an exact payoff', () => {
    expect(isLoanOverpayment({ amount: 49000, maxPayment: 49000, decimals: 2 })).toBe(false);
  });

  it('tolerates sub-cent float drift at the boundary', () => {
    expect(isLoanOverpayment({ amount: 49000.004, maxPayment: 49000, decimals: 2 })).toBe(false);
  });

  it('is true once the amount clears the cap past the slack', () => {
    expect(isLoanOverpayment({ amount: 49000.01, maxPayment: 49000, decimals: 2 })).toBe(true);
    expect(isLoanOverpayment({ amount: 60000, maxPayment: 49000, decimals: 2 })).toBe(true);
  });

  it.each<[number, number, boolean]>([
    [3, 49000.0004, false],
    [3, 49000.004, true],
    [0, 49000.4, false],
    [0, 49001, true],
  ])('at %d decimals lets only half a minor unit of drift through: %d → %s', (decimals, amount, expected) => {
    expect(isLoanOverpayment({ amount, maxPayment: 49000, decimals })).toBe(expected);
  });

  it('is false for a non-finite amount (defer to the required-field rule)', () => {
    expect(isLoanOverpayment({ amount: Number.NaN, maxPayment: 49000, decimals: 2 })).toBe(false);
  });
});

describe('isLoanPaymentPreAnchor', () => {
  it('is true when the payment date is strictly before the anchor date', () => {
    expect(
      isLoanPaymentPreAnchor({ paymentDate: new Date('2026-01-14T10:00:00Z'), balanceAnchorDate: '2026-01-15' }),
    ).toBe(true);
  });

  it('is false when the payment date equals the anchor date (counted, not exempt)', () => {
    expect(
      isLoanPaymentPreAnchor({ paymentDate: new Date('2026-01-15T00:00:00Z'), balanceAnchorDate: '2026-01-15' }),
    ).toBe(false);
  });

  it('is false when the payment date is after the anchor date', () => {
    expect(
      isLoanPaymentPreAnchor({ paymentDate: new Date('2026-02-01T10:00:00Z'), balanceAnchorDate: '2026-01-15' }),
    ).toBe(false);
  });

  it('classifies by the UTC day, matching the backend, not the browser-local day', () => {
    // 23:00 UTC on Jan 14 is already Jan 15 in UTC+2 — still pre-anchor, because the
    // backend buckets legs by SQL DATE("time") in a UTC database.
    expect(
      isLoanPaymentPreAnchor({ paymentDate: new Date('2026-01-14T23:00:00Z'), balanceAnchorDate: '2026-01-15' }),
    ).toBe(true);
  });

  it('accepts an ISO date string for the payment date', () => {
    expect(isLoanPaymentPreAnchor({ paymentDate: '2026-01-14', balanceAnchorDate: '2026-01-15' })).toBe(true);
  });

  it('is false when the anchor date is unknown (null/undefined)', () => {
    expect(isLoanPaymentPreAnchor({ paymentDate: new Date('2020-01-01'), balanceAnchorDate: null })).toBe(false);
    expect(isLoanPaymentPreAnchor({ paymentDate: new Date('2020-01-01'), balanceAnchorDate: undefined })).toBe(false);
  });

  it('is false when the payment date is missing', () => {
    expect(isLoanPaymentPreAnchor({ paymentDate: null, balanceAnchorDate: '2026-01-15' })).toBe(false);
  });
});

describe('hasUnequalLoanLegs', () => {
  it.each([
    { name: 'same-currency legs with different amounts', legB: { amount: 400, currencyCode: 'USD' }, expected: true },
    { name: 'equal same-currency legs', legB: { amount: 500, currencyCode: 'USD' }, expected: false },
    { name: 'cross-currency legs', legB: { amount: 540, currencyCode: 'EUR' }, expected: false },
    { name: 'a missing leg', legB: undefined, expected: false },
  ])('is $expected for $name', ({ legB, expected }) => {
    expect(hasUnequalLoanLegs({ legA: { amount: 500, currencyCode: 'USD' }, legB })).toBe(expected);
  });
});
