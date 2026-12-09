import { describe, expect, it } from 'vitest';

import { looksLikeMissingPayments } from './missing-payments';

describe('looksLikeMissingPayments', () => {
  it('flags a first payment more than two months after the start', () => {
    expect(looksLikeMissingPayments({ startDate: '2024-03-01', firstPaymentAt: '2026-11-01T10:00:00.000Z' })).toBe(
      true,
    );
  });

  it('accepts a first payment within two months of the start', () => {
    expect(looksLikeMissingPayments({ startDate: '2026-09-15', firstPaymentAt: '2026-11-01T10:00:00.000Z' })).toBe(
      false,
    );
  });

  it('never flags a loan without payments', () => {
    expect(looksLikeMissingPayments({ startDate: '2020-01-01', firstPaymentAt: null })).toBe(false);
  });
});
