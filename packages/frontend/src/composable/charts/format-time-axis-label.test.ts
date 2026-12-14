import * as d3 from 'd3';
import { addDays, format as formatDate } from 'date-fns';

import { formatTimeAxisLabel, getTimeAxisTicks } from './format-time-axis-label';

const format = (_date: Date, pattern: string) => pattern;
const date = new Date(2026, 0, 15);

describe('formatTimeAxisLabel', () => {
  it.each([
    [365, 'MMM yyyy'],
    [364, 'MMM'],
    [61, 'MMM'],
    [60, 'MMM d'],
    [1, 'MMM d'],
  ])('a %d-day span uses %s', (spanDays, pattern) => {
    expect(formatTimeAxisLabel({ date, spanDays, format })).toBe(pattern);
  });
});

describe('getTimeAxisTicks', () => {
  const starts = [new Date(2025, 11, 1), new Date(2025, 11, 20)];
  const spans = [1, 7, 30, 61, 90, 200, 364, 365, 400, 800, 3650];
  const tickCounts = [2, 4, 7, 13];

  it('never gives two ticks the same label', () => {
    for (const start of starts) {
      for (const spanDays of spans) {
        for (const maxTicks of tickCounts) {
          const ticks = d3
            .scaleTime()
            .domain([start, addDays(start, spanDays)])
            .ticks(getTimeAxisTicks({ spanDays, maxTicks }) as number);
          const labels = ticks.map((tick) => formatTimeAxisLabel({ date: tick, spanDays, format: formatDate }));
          expect(new Set(labels).size, `${start.toDateString()} +${spanDays}d, ${maxTicks} ticks`).toBe(labels.length);
        }
      }
    }
  });
});
