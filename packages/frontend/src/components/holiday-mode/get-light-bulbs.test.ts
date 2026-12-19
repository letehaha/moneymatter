import { describe, expect, it } from 'vitest';

import { getLightBulbs, getSwagCount, SWAG_DEPTH_PX } from './get-light-bulbs';

describe('getSwagCount', () => {
  it('scales with the width and never drops below one', () => {
    expect(getSwagCount({ width: 0 })).toBe(1);
    expect(getSwagCount({ width: 390 })).toBe(1);
    expect(getSwagCount({ width: 1200 })).toBe(3);
  });
});

describe('getLightBulbs', () => {
  it('spreads bulbs evenly across the full width, hanging within the swag depth', () => {
    const bulbs = getLightBulbs({ width: 1200 });

    expect(bulbs).toHaveLength(24);
    expect(bulbs[0]!.x).toBeCloseTo(25);
    expect(bulbs.at(-1)!.x).toBeCloseTo(1175);
    bulbs.slice(1).forEach((bulb, index) => expect(bulb.x - bulbs[index]!.x).toBeCloseTo(50));
    bulbs.forEach(({ y }) => {
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThanOrEqual(SWAG_DEPTH_PX);
    });
    expect(bulbs[3]!.y).toBeGreaterThan(bulbs[0]!.y);
    expect(bulbs[8]!.y).toBeCloseTo(bulbs[0]!.y);
  });
});
