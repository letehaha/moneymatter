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
