import { describe, expect, it } from 'vitest';

import { buildMiniChartPaths } from './mini-chart-paths';

const point = ({ year, balance }: { year: number; balance: number }) => ({ date: new Date(year, 0, 1), balance });

describe('buildMiniChartPaths', () => {
  it('spans the box from the earliest to the latest date across every series', () => {
    const paths = buildMiniChartPaths({
      actual: [point({ year: 2020, balance: 100 }), point({ year: 2022, balance: 50 })],
      projected: [point({ year: 2022, balance: 50 }), point({ year: 2024, balance: 0 })],
      schedule: null,
      width: 100,
      height: 50,
      padding: 0,
    })!;

    expect(paths.actual).toBe('M0.0,0.0 L50.0,25.0');
    expect(paths.projected).toBe('M50.0,25.0 L100.0,50.0');
    expect(paths.schedule).toBeNull();
    expect(paths.today.x).toBeCloseTo(50, 0);
    expect(paths.today.y).toBe(25);
  });

  it('closes the actual line down to the baseline for the area', () => {
    const paths = buildMiniChartPaths({
      actual: [point({ year: 2020, balance: 100 }), point({ year: 2021, balance: 80 })],
      projected: null,
      schedule: null,
      width: 100,
      height: 50,
      padding: 0,
    })!;

    expect(paths.actualArea).toBe('M0.0,0.0 L100.0,10.0 L100.0,50 L0.0,50 Z');
  });

  it('is null without actual points', () => {
    expect(buildMiniChartPaths({ actual: [], projected: null, schedule: null, width: 1, height: 1 })).toBeNull();
  });
});
