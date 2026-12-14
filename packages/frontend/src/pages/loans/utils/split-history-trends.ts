import type { SplitBucket, SplitPart } from './split-history-buckets';

const SAME_PCT = 0.05;
const EPSILON = 1e-6;

export interface SplitPoint {
  index: number;
  value: number;
}

export type SplitDrift =
  | { kind: 'single'; value: number }
  | { kind: 'constant'; value: number }
  | { kind: 'same'; value: number; since: Date }
  /** `pct` is null when the first value is 0. */
  | { kind: 'change'; direction: 'up' | 'down'; pct: number | null; since: Date };

/** Buckets where the part's value is known, leaving out clipped outliers. */
export const knownPoints = ({ buckets, part }: { buckets: SplitBucket[]; part: SplitPart }): SplitPoint[] =>
  buckets.flatMap((bucket, index) =>
    bucket.known[part] && bucket.overflow === 0 ? [{ index, value: bucket[part] }] : [],
  );

const isEqual = ({ a, b }: { a: number; b: number }) => Math.abs(a - b) <= EPSILON * Math.max(1, Math.abs(a));

export const getSplitDrift = ({ buckets, part }: { buckets: SplitBucket[]; part: SplitPart }): SplitDrift | null => {
  const points = knownPoints({ buckets, part });
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  if (points.length === 1) return { kind: 'single', value: last.value };
  if (points.every((point) => isEqual({ a: point.value, b: first.value }))) {
    return { kind: 'constant', value: first.value };
  }
  const since = buckets[first.index]!.start;
  if (isEqual({ a: last.value, b: first.value })) return { kind: 'same', value: last.value, since };
  const direction = last.value > first.value ? 'up' : 'down';
  if (first.value === 0) return { kind: 'change', direction, pct: null, since };
  const pct = Math.abs(((last.value - first.value) / first.value) * 100);
  if (pct < SAME_PCT) return { kind: 'same', value: last.value, since };
  return { kind: 'change', direction, pct, since };
};

export interface TrendLine {
  /** SVG polyline `points`, one per run of consecutive known buckets. */
  segments: string[];
  /** Dashed links over the buckets whose value isn't known. */
  gaps: { x1: number; y1: number; x2: number; y2: number }[];
  last: { x: number; y: number };
  min: number;
  max: number;
}

/** Each line gets its own scale: min at the bottom, max at the top of the `width` × `height` box. */
export const buildTrendLine = ({
  points,
  count,
  width,
  height,
  padding = 6,
}: {
  points: SplitPoint[];
  count: number;
  width: number;
  height: number;
  padding?: number;
}): TrendLine | null => {
  if (points.length === 0) return null;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = ({ index }: { index: number }) =>
    count === 1 ? width / 2 : padding + (index * (width - padding * 2)) / (count - 1);
  const y = ({ value }: { value: number }) =>
    max === min ? height / 2 : padding + ((max - value) / (max - min)) * (height - padding * 2);

  const segments: string[] = [];
  const gaps: TrendLine['gaps'] = [];
  let current: string[] = [];
  points.forEach((point, position) => {
    const previous = points[position - 1];
    if (previous && point.index !== previous.index + 1) {
      segments.push(current.join(' '));
      gaps.push({ x1: x(previous), y1: y(previous), x2: x(point), y2: y(point) });
      current = [];
    }
    current.push(`${x(point).toFixed(1)},${y(point).toFixed(1)}`);
  });
  segments.push(current.join(' '));

  const last = points.at(-1)!;
  return { segments, gaps, last: { x: x(last), y: y(last) }, min, max };
};
