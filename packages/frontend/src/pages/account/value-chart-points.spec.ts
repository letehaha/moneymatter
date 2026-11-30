import { describe, expect, it } from 'vitest';

import { buildValueChartPoints } from './value-chart-points';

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

  it('sorts valuations by date and carries the latest value to today', () => {
    const points = buildValueChartPoints({
      valuations: [
        valuation({ valueDate: '2026-06-01', valueSetTo: 250_000 }),
        valuation({ valueDate: '2026-01-15', valueSetTo: 200_000 }),
      ],
      currentValue: 250_000,
      today: TODAY,
    });

    expect(asPlain(points)).toEqual([
      { date: new Date(2026, 0, 15).toDateString(), value: 200_000 },
      { date: new Date(2026, 5, 1).toDateString(), value: 250_000 },
      { date: new Date(2026, 10, 29).toDateString(), value: 250_000 },
    ]);
    expect(points.map((point) => point.carried)).toEqual([undefined, undefined, true]);
  });

  it('dates a valuation by its valueDate, not its stored time', () => {
    const [point] = buildValueChartPoints({
      valuations: [{ time: new Date('2026-03-10T12:00:00.000Z'), valueDate: '2026-03-10', valueSetTo: 5 }],
      currentValue: 5,
      today: new Date(2026, 2, 10),
    });

    expect(point!.date).toEqual(new Date(2026, 2, 10));
  });

  it('turns one past valuation into a flat step up to today', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-09-01', valueSetTo: 1000 })],
      currentValue: 1000,
      today: TODAY,
    });

    expect(asPlain(points)).toEqual([
      { date: new Date(2026, 8, 1).toDateString(), value: 1000 },
      { date: new Date(2026, 10, 29).toDateString(), value: 1000 },
    ]);
  });

  it('ends the line on the current value when transfers moved it after the latest valuation', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-01-10', valueSetTo: 300_000 })],
      currentValue: 315_000,
      today: TODAY,
    });

    expect(asPlain(points)).toEqual([
      { date: new Date(2026, 0, 10).toDateString(), value: 300_000 },
      { date: new Date(2026, 10, 29).toDateString(), value: 315_000 },
    ]);
    expect(points.at(-1)!.carried).toBe(true);
  });

  it('keeps a single point when the only valuation is dated today', () => {
    const points = buildValueChartPoints({
      valuations: [valuation({ valueDate: '2026-11-29', valueSetTo: 1000 })],
      currentValue: 1000,
      today: TODAY,
    });

    expect(asPlain(points)).toEqual([{ date: new Date(2026, 10, 29).toDateString(), value: 1000 }]);
    expect(points[0]!.carried).toBeUndefined();
  });

  it('skips rows without a value', () => {
    const points = buildValueChartPoints({
      valuations: [
        valuation({ valueDate: '2026-11-29', valueSetTo: null }),
        valuation({ valueDate: '2026-11-29', valueSetTo: 0 }),
      ],
      currentValue: 0,
      today: TODAY,
    });

    expect(asPlain(points)).toEqual([{ date: new Date(2026, 10, 29).toDateString(), value: 0 }]);
  });
});
