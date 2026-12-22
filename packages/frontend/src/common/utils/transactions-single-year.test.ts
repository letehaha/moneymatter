import { describe, expect, it } from 'vitest';

import { areTransactionsInOneYear } from './transactions-single-year';

const tx = (time: string) => ({ time: new Date(time), valueDate: null });

describe('areTransactionsInOneYear', () => {
  it('is true for an empty list and for one year', () => {
    expect(areTransactionsInOneYear({ transactions: [] })).toBe(true);
    expect(areTransactionsInOneYear({ transactions: [tx('2026-01-02T10:00:00'), tx('2026-12-30T10:00:00')] })).toBe(
      true,
    );
  });

  it('reads the value date over the stored time', () => {
    const valuation = { time: new Date('2026-01-01T10:00:00'), valueDate: '2025-12-31' };
    expect(areTransactionsInOneYear({ transactions: [valuation, tx('2026-03-01T10:00:00')] })).toBe(false);
    expect(areTransactionsInOneYear({ transactions: [valuation, tx('2025-06-01T10:00:00')] })).toBe(true);
  });

  it('is false when rows span two years', () => {
    expect(areTransactionsInOneYear({ transactions: [tx('2025-12-31T10:00:00'), tx('2026-01-01T10:00:00')] })).toBe(
      false,
    );
  });
});
