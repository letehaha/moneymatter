import { Money } from '@common/types/money';
import { describe, expect, it } from '@jest/globals';

import { assignmentMinorUnits, isEmptyAssignment } from './resolve-assigned';

describe('assignmentMinorUnits', () => {
  it('reads the amounts as minor units at the given decimals', () => {
    const row = {
      baselineAmount: Money.fromDecimal('1.234'),
      overrideAmount: Money.fromDecimal('0.5'),
      carryPolicy: 'floor' as const,
      autoCover: true,
    };

    expect(assignmentMinorUnits({ row, decimals: 3 })).toEqual({
      baselineAmount: 1_234,
      overrideAmount: 500,
      carryPolicy: 'floor',
      autoCover: true,
    });
    expect(assignmentMinorUnits({ row, decimals: 2 })).toEqual({
      baselineAmount: 123,
      overrideAmount: 50,
      carryPolicy: 'floor',
      autoCover: true,
    });
  });

  it('keeps an absent amount null', () => {
    const row = { baselineAmount: null, overrideAmount: null, carryPolicy: null, autoCover: null };

    expect(assignmentMinorUnits({ row, decimals: 0 })).toEqual(row);
  });
});

describe('isEmptyAssignment', () => {
  const empty = { baselineAmount: null, overrideAmount: null, carryPolicy: null, autoCover: null };

  it('treats a row with nothing set as empty', () => {
    expect(isEmptyAssignment(empty)).toBe(true);
  });

  it('keeps a row that only switches auto-cover off', () => {
    expect(isEmptyAssignment({ ...empty, autoCover: false })).toBe(false);
  });
});
