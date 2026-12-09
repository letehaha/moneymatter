import { describe, expect, it } from 'vitest';

import { assetEquity, collateralSummary } from './loan-collateral-summary';

const loan = ({ refCurrentBalance }: { refCurrentBalance: number }) => ({ refCurrentBalance });

describe('collateralSummary', () => {
  it('adds up the debt of every linked loan', () => {
    expect(
      collateralSummary({
        refValue: 300_000,
        loans: [loan({ refCurrentBalance: -200_000 }), loan({ refCurrentBalance: -25_000 })],
      }),
    ).toEqual({
      owed: 225_000,
      equity: 75_000,
      loanToValue: 0.75,
    });
  });

  it('counts a settled or overpaid loan as no debt', () => {
    expect(
      collateralSummary({ refValue: 100, loans: [loan({ refCurrentBalance: 0 }), loan({ refCurrentBalance: 50 })] }),
    ).toEqual({
      owed: 0,
      equity: 100,
      loanToValue: 0,
    });
  });

  it('goes negative when more is owed than the collateral is worth', () => {
    expect(collateralSummary({ refValue: 100, loans: [loan({ refCurrentBalance: -150 })] })).toMatchObject({
      equity: -50,
      loanToValue: 1.5,
    });
  });

  it.each([0, -10])('has no loan-to-value on a collateral worth %d', (refValue) => {
    expect(collateralSummary({ refValue, loans: [loan({ refCurrentBalance: -40 })] }).loanToValue).toBeNull();
  });
});

describe('assetEquity', () => {
  it('carries base-currency debt back into the asset currency', () => {
    // 7,000 in the asset's currency is worth 300,000 in base currency; 200,000 base is owed.
    const equity = assetEquity({ value: 7_000, refValue: 300_000, loans: [loan({ refCurrentBalance: -200_000 })] })!;

    expect(equity.refOwed).toBe(200_000);
    expect(equity.owed).toBeCloseTo(4_666.67, 2);
    expect(equity.yours).toBeCloseTo(2_333.33, 2);
    expect(equity.yoursShare).toBeCloseTo(1 / 3, 10);
  });

  it('goes negative and clamps the share to 0 when more is owed than the asset is worth', () => {
    expect(assetEquity({ value: 100, refValue: 100, loans: [loan({ refCurrentBalance: -150 })] })).toEqual({
      refOwed: 150,
      owed: 150,
      yours: -50,
      yoursShare: 0,
    });
  });

  it.each([0, -10])('keeps the base-currency debt on an asset worth %d', (refValue) => {
    expect(assetEquity({ value: refValue, refValue, loans: [loan({ refCurrentBalance: -40 })] })).toEqual({
      refOwed: 40,
      owed: null,
      yours: null,
      yoursShare: null,
    });
  });

  it('has nothing to show without loans', () => {
    expect(assetEquity({ value: 100, refValue: 100, loans: [] })).toBeNull();
  });
});
