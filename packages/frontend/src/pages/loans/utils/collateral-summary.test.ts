import { describe, expect, it } from 'vitest';

import { collateralSummary } from './collateral-summary';

const loan = (refCurrentBalance: number) => ({ refCurrentBalance });

describe('collateralSummary', () => {
  it('adds up the debt of every linked loan', () => {
    expect(collateralSummary({ refValue: 300_000, loans: [loan(-200_000), loan(-25_000)] })).toEqual({
      owed: 225_000,
      equity: 75_000,
      loanToValue: 0.75,
    });
  });

  it('counts a settled or overpaid loan as no debt', () => {
    expect(collateralSummary({ refValue: 100, loans: [loan(0), loan(50)] })).toEqual({
      owed: 0,
      equity: 100,
      loanToValue: 0,
    });
  });

  it('goes negative when more is owed than the collateral is worth', () => {
    expect(collateralSummary({ refValue: 100, loans: [loan(-150)] })).toMatchObject({ equity: -50, loanToValue: 1.5 });
  });

  it.each([0, -10])('has no loan-to-value on a collateral worth %d', (refValue) => {
    expect(collateralSummary({ refValue, loans: [loan(-40)] }).loanToValue).toBeNull();
  });
});
