interface MiniChartPoint {
  date: Date;
  balance: number;
}

interface MiniChartPaths {
  /** Balance so far, ending at today's point. */
  actual: string;
  /** The actual line closed down to the baseline, for the fill under it. */
  actualArea: string;
  projected: string | null;
  schedule: string | null;
  today: { x: number; y: number };
}

/**
 * SVG path data for the sidebar payoff chart, in a `width` × `height` box. The x axis runs from the
 * earliest to the latest date across the series, the y axis from 0 to the highest balance.
 */
export const buildMiniChartPaths = ({
  actual,
  projected,
  schedule,
  width,
  height,
  padding = 4,
}: {
  actual: MiniChartPoint[];
  projected: MiniChartPoint[] | null;
  schedule: MiniChartPoint[] | null;
  width: number;
  height: number;
  padding?: number;
}): MiniChartPaths | null => {
  if (actual.length === 0) return null;
  const all = [...actual, ...(projected ?? []), ...(schedule ?? [])];
  const times = all.map((point) => point.date.getTime());
  const minTime = Math.min(...times);
  const span = Math.max(1, Math.max(...times) - minTime);
  const maxBalance = Math.max(1, ...all.map((point) => point.balance));

  const x = (date: Date) => ((date.getTime() - minTime) / span) * width;
  const y = (balance: number) => padding + (1 - balance / maxBalance) * (height - padding * 2);
  const line = (points: MiniChartPoint[]) =>
    points
      .map((point, index) => `${index ? 'L' : 'M'}${x(point.date).toFixed(1)},${y(point.balance).toFixed(1)}`)
      .join(' ');

  const last = actual.at(-1)!;
  const first = actual[0]!;
  return {
    actual: line(actual),
    actualArea: `${line(actual)} L${x(last.date).toFixed(1)},${height} L${x(first.date).toFixed(1)},${height} Z`,
    projected: projected && projected.length > 1 ? line(projected) : null,
    schedule: schedule && schedule.length > 1 ? line(schedule) : null,
    today: { x: x(last.date), y: y(last.balance) },
  };
};
