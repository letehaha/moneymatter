import { describe, expect, it } from 'vitest';

import { isBulbPowered } from './is-bulb-powered';

const COUNT = 24;
const getPowered = ({ elapsedMs }: { elapsedMs: number }) =>
  Array.from({ length: COUNT }, (_, index) => isBulbPowered({ index, count: COUNT, elapsedMs }));

describe('isBulbPowered', () => {
  it('sweeps from left to right, flickers and ends with every bulb on', () => {
    expect(getPowered({ elapsedMs: 0 }).lastIndexOf(true)).toBe(0);

    const midSweep = getPowered({ elapsedMs: 550 });
    expect(midSweep.slice(13)).not.toContain(true);
    expect(midSweep.slice(0, 13)).toContain(true);
    expect(midSweep.slice(0, 13)).toContain(false);

    expect(getPowered({ elapsedMs: 1800 })).not.toContain(false);
    expect(getPowered({ elapsedMs: 60_000 })).not.toContain(false);
  });

  it('turns bulbs off again after their first flash', () => {
    const timeline = Array.from({ length: 180 }, (_, frame) => getPowered({ elapsedMs: frame * 10 }));
    const relitBulbs = Array.from({ length: COUNT }, (_, index) => index).filter((index) => {
      const states = timeline.map((frame) => frame[index]);
      return states.indexOf(false, states.indexOf(true)) !== -1;
    });

    expect(relitBulbs.length).toBeGreaterThan(COUNT * 0.8);
  });
});
