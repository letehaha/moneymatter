import { describe, expect, it } from 'vitest';

import { getStringDrop } from './get-string-drop';

describe('getStringDrop', () => {
  it('falls from above, overshoots, rebounds and settles at rest', () => {
    const timeline = Array.from({ length: 400 }, (_, frame) => getStringDrop({ elapsedMs: frame * 10 }));
    const sags = timeline.map(({ sagFactor }) => sagFactor);
    const deepest = sags.indexOf(Math.max(...sags));

    expect(timeline[0]!.offsetY).toBeLessThan(-40);
    timeline.slice(1).forEach(({ offsetY }, index) => {
      expect(offsetY).toBeGreaterThanOrEqual(timeline[index]!.offsetY);
      expect(offsetY).toBeLessThanOrEqual(0);
    });

    expect(sags[deepest]).toBeGreaterThan(2);
    const rebound = Math.min(...sags.slice(deepest));
    expect(rebound).toBeLessThan(0.8);
    // A negative sag would bend the string upwards.
    expect(rebound).toBeGreaterThan(0);

    expect(timeline.at(-1)!.offsetY).toBe(0);
    expect(sags.at(-1)).toBeCloseTo(1, 2);
  });
});
