import { describe, expect, it } from 'vitest';

import {
  type ValueChartPoint,
  buildValueChartPoints,
  clipPointsToRange,
  collapseNearbyPoints,
  getAvailableRanges,
  getDefaultRange,
} from './value-chart-points';

const TODAY = new Date(2026, 10, 29, 15, 30);

const valuation = ({ valueDate, valueSetTo }: { valueDate: string; valueSetTo: number | null }) => ({
  time: new Date(`${valueDate}T12:00:00.000Z`),
  valueDate,
  valueSetTo,
});

const asPlain = (points: ReturnType<typeof buildValueChartPoints>) =>
  points.map((point) => ({ date: point.date.toDateString(), value: point.value }));

describe('buildValueChartPoints', () => {
  it('returns no points without valuations', () => {
    expect(buildValueChartPoints({ valuations: [], currentValue: 0, today: TODAY })).toEqual([]);
  });

  it('starts at zero the day before the first valuation and carries the latest value to today', () => {
    const points = buildValueChartPoints({
      valuations: [
        valuation({ valueDate: '2026-06-01', valueSetTo: 250_000 }),
        valuation({ valueDate: '2026-01-15', valueSetTo: 200_000 }),
      ],
      currentValue: 250_000,
      today: TODAY,
    });

    expect(asPlain(points)).toEqual([
      { date: new Date(2026, 0, 14).toDateString(), value: 0 },
      { date: new Date(2026, 0, 15).toDateString(), value: 200_000 },
      { date: new Date(2026, 5, 1).toDateString(), value: 250_000 },
      { date: new Date(2026, 10, 29).toDateString(), value: 250_000 },
    ]);
    expect(points.map((point) => point.kind)).toEqual(['start', 'valuation', 'valuation', 'carried']);
  });

  it('dates a valuation by its valueDate, not its stored time', () => {
    const [, point] = buildValueChartPoints({
      valuations: [{ time: new Date('2026-03-10T12:00:00.000Z'), valueDate: '2026-03-10', valueSetTo: 5 }],
      currentValue: 5,
      today: new Date(2026, 2, 10),
    });

    expect(point!.date).toEqual(new Date(2026, 2, 10));
  });

  it('ends the line on the current value', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-01-10', valueSetTo: 300_000 })],
      currentValue: 315_000,
      today: TODAY,
    });

    expect(asPlain(points).at(-1)).toEqual({ date: new Date(2026, 10, 29).toDateString(), value: 315_000 });
    expect(points.at(-1)!.kind).toBe('carried');
  });

  it('carries a valuation dated today on to the current time', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-11-29', valueSetTo: 1000 })],
      currentValue: 1000,
      today: TODAY,
    });

    expect(points.map(({ date, value }) => ({ date, value }))).toEqual([
      { date: new Date(2026, 10, 28), value: 0 },
      { date: new Date(2026, 10, 29), value: 1000 },
      { date: TODAY, value: 1000 },
    ]);
  });

  it('does not carry past a valuation dated after today', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-11-30', valueSetTo: 1000 })],
      currentValue: 1000,
      today: TODAY,
    });

    expect(points.some((point) => point.kind === 'carried')).toBe(false);
  });

  it('starts at the purchase when it is dated before the first valuation', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-06-01', valueSetTo: 250_000 })],
      currentValue: 250_000,
      today: TODAY,
      purchase: { date: new Date(2025, 2, 14), price: 240_000 },
    });

    expect(asPlain(points)).toEqual([
      { date: new Date(2025, 2, 14).toDateString(), value: 240_000 },
      { date: new Date(2026, 5, 1).toDateString(), value: 250_000 },
      { date: new Date(2026, 10, 29).toDateString(), value: 250_000 },
    ]);
    expect(points.map((point) => point.kind)).toEqual(['purchase', 'valuation', 'carried']);
  });

  it('keeps the zero start for a purchase on the day of the first valuation or after it', () => {
    for (const date of [new Date(2026, 10, 29), new Date(2026, 11, 5)]) {
      const points = buildValueChartPoints({
        valuations: [valuation({ valueDate: '2026-11-29', valueSetTo: 1000 })],
        currentValue: 1000,
        today: TODAY,
        purchase: { date, price: 900 },
      });

      expect(points.map(({ date: day, value }) => ({ date: day, value }))).toEqual([
        { date: new Date(2026, 10, 28), value: 0 },
        { date: new Date(2026, 10, 29), value: 1000 },
        { date: TODAY, value: 1000 },
      ]);
    }
  });

  it('keeps a zero value', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-11-29', valueSetTo: 0 })],
      currentValue: 0,
      today: TODAY,
    });

    expect(asPlain(points)).toEqual([
      { date: new Date(2026, 10, 28).toDateString(), value: 0 },
      { date: new Date(2026, 10, 29).toDateString(), value: 0 },
      { date: new Date(2026, 10, 29).toDateString(), value: 0 },
    ]);
    expect(points.map((point) => point.kind)).toEqual(['start', 'valuation', 'carried']);
  });

  it('keeps same-day valuations in the order they were saved, so the later one is in effect', () => {
    const points = buildValueChartPoints({
      valuations: [
        valuation({ valueDate: '2026-06-02', valueSetTo: 300 }),
        valuation({ valueDate: '2026-06-01', valueSetTo: 100 }),
        valuation({ valueDate: '2026-06-01', valueSetTo: 200 }),
      ],
      currentValue: 300,
      today: TODAY,
    });

    expect(points.filter((point) => point.kind === 'valuation').map((point) => point.value)).toEqual([100, 200, 300]);
  });
});

const point = (date: Date, value: number, kind: ValueChartPoint['kind'] = 'valuation'): ValueChartPoint => ({
  date,
  value,
  kind,
});

// A purchase ten years back, then valuations in the last weeks.
const LONG_HISTORY = [
  point(new Date(2016, 0, 10), 150_000, 'purchase'),
  point(new Date(2026, 10, 1), 125_000),
  point(new Date(2026, 10, 20), 171_000),
  point(TODAY, 172_000, 'carried'),
];

describe('chart ranges', () => {
  it('offers only the ranges that cut the history, and defaults to the shortest one holding every valuation', () => {
    expect(getAvailableRanges({ points: LONG_HISTORY, today: TODAY })).toEqual(['3m', '1y', '5y', 'all']);
    expect(getDefaultRange({ points: LONG_HISTORY, today: TODAY })).toBe('3m');
  });

  it('ignores the purchase when picking the default, and falls back to all when no range holds every valuation', () => {
    const recent = [point(new Date(2025, 0, 1), 200), point(TODAY, 200, 'carried')];

    expect(getDefaultRange({ points: [point(new Date(2016, 0, 10), 100, 'purchase'), ...recent], today: TODAY })).toBe(
      '5y',
    );
    expect(getDefaultRange({ points: [point(new Date(2016, 0, 10), 100), ...recent], today: TODAY })).toBe('all');
  });

  it('offers only all for a history shorter than the shortest range', () => {
    const points = [point(new Date(2026, 10, 1), 0, 'start'), point(new Date(2026, 10, 2), 100)];

    expect(getAvailableRanges({ points, today: TODAY })).toEqual(['all']);
    expect(getAvailableRanges({ points: [], today: TODAY })).toEqual(['all']);
    expect(getDefaultRange({ points, today: TODAY })).toBe('all');
  });

  it('starts a clipped line at the range start with the value then in effect', () => {
    const from = new Date(2026, 8, 1);

    expect(clipPointsToRange({ points: LONG_HISTORY, from })).toEqual([
      point(from, 150_000, 'edge'),
      ...LONG_HISTORY.slice(1),
    ]);
    expect(clipPointsToRange({ points: LONG_HISTORY, from: null })).toBe(LONG_HISTORY);
    expect(clipPointsToRange({ points: LONG_HISTORY, from: new Date(2010, 0, 1) })).toBe(LONG_HISTORY);
  });
});

describe('collapseNearbyPoints', () => {
  const x = (p: ValueChartPoint) => p.value;
  const at = (value: number, kind: ValueChartPoint['kind'] = 'valuation') => point(TODAY, value, kind);

  it('keeps the latest point of each group closer than the gap', () => {
    const points = [at(0, 'purchase'), at(100), at(103), at(105, 'carried')];

    expect(collapseNearbyPoints({ points, x, minGapPx: 6 })).toEqual([at(0, 'purchase'), at(105, 'carried')]);
  });

  it('measures the gap from the first point of a group, so a chain of close points does not merge into one', () => {
    const points = [at(0), at(4), at(8), at(12)];

    expect(collapseNearbyPoints({ points, x, minGapPx: 6 }).map(x)).toEqual([4, 12]);
  });
});
