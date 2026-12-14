import { describe, expect, it } from 'vitest';

import type { SplitBucket } from './split-history-buckets';
import { buildTrendLine, getSplitDrift, knownPoints } from './split-history-trends';

const bucket = ({
  month,
  principal = 6000,
  interest = 2500,
  known = true,
  overflow = 0,
}: {
  month: number;
  principal?: number;
  interest?: number;
  known?: boolean;
  overflow?: number;
}): SplitBucket => ({
  start: new Date(2026, month, 1),
  paymentsCount: 1,
  principal,
  interest,
  fees: 25,
  notSplit: 0,
  total: principal + interest + 25,
  known: { principal: true, interest: known, fees: known },
  overflow,
  rateChange: null,
});

describe('getSplitDrift', () => {
  it('reports a single value, a constant value, and nothing without known points', () => {
    expect(getSplitDrift({ buckets: [bucket({ month: 0 })], part: 'principal' })).toEqual({
      kind: 'single',
      value: 6000,
    });
    expect(getSplitDrift({ buckets: [bucket({ month: 0 }), bucket({ month: 1 })], part: 'principal' })).toEqual({
      kind: 'constant',
      value: 6000,
    });
    expect(getSplitDrift({ buckets: [bucket({ month: 0, known: false })], part: 'interest' })).toBeNull();
  });

  it('reports the change from the first to the last known value, skipping unknown and clipped buckets', () => {
    const buckets = [
      bucket({ month: 0, interest: 2560 }),
      bucket({ month: 1, interest: 9999, known: false }),
      bucket({ month: 2, interest: 9999, overflow: 5000 }),
      bucket({ month: 3, interest: 2415 }),
    ];
    const drift = getSplitDrift({ buckets, part: 'interest' });

    expect(drift).toMatchObject({ kind: 'change', direction: 'down', since: buckets[0]!.start });
    expect(drift?.kind === 'change' && drift.pct).toBeCloseTo(5.66, 2);
    expect(knownPoints({ buckets, part: 'interest' }).map((point) => point.index)).toEqual([0, 3]);
  });

  it('has no percentage when the first value is 0, and calls tiny changes the same', () => {
    expect(
      getSplitDrift({
        buckets: [bucket({ month: 0, interest: 0 }), bucket({ month: 1, interest: 10 })],
        part: 'interest',
      }),
    ).toMatchObject({ kind: 'change', direction: 'up', pct: null });
    expect(
      getSplitDrift({
        buckets: [
          bucket({ month: 0, interest: 10000 }),
          bucket({ month: 1, interest: 9000 }),
          bucket({ month: 2, interest: 10001 }),
        ],
        part: 'interest',
      }),
    ).toMatchObject({ kind: 'same', value: 10001 });
  });
  it('calls a part that ends where it started the same, even from 0', () => {
    const fees = [0, 0, 25, 0].map((value, month) => ({ ...bucket({ month }), fees: value }));

    expect(getSplitDrift({ buckets: fees, part: 'fees' })).toEqual({ kind: 'same', value: 0, since: fees[0]!.start });
  });
});

describe('buildTrendLine', () => {
  it('splits the line at unknown buckets and joins the pieces with a gap', () => {
    const line = buildTrendLine({
      points: [
        { index: 0, value: 10 },
        { index: 1, value: 20 },
        { index: 3, value: 30 },
      ],
      count: 4,
      width: 112,
      height: 64,
      padding: 6,
    })!;

    expect(line.segments).toEqual(['6.0,58.0 39.3,32.0', '106.0,6.0']);
    expect(line.gaps).toEqual([{ x1: 39.333333333333336, y1: 32, x2: 106, y2: 6 }]);
    expect(line.last).toEqual({ x: 106, y: 6 });
    expect([line.min, line.max]).toEqual([10, 30]);
  });

  it('centres a flat or single-point line', () => {
    expect(buildTrendLine({ points: [], count: 3, width: 100, height: 64 })).toBeNull();
    expect(buildTrendLine({ points: [{ index: 0, value: 5 }], count: 1, width: 100, height: 64 })!.last).toEqual({
      x: 50,
      y: 32,
    });
  });
});
