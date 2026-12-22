import { describe, expect, it } from 'vitest';

import { getGarlandBulbs, getGarlandNeedles } from './get-garland';

const rect = { x: 5, y: 5, width: 83, height: 42, rx: 8 };

describe('getGarlandNeedles', () => {
  it('surrounds the rectangle with needles that point outward and stay close to its edge', () => {
    const paths = getGarlandNeedles({ rect, toneCount: 3 });
    const needles = paths.flatMap((path) =>
      [...path.matchAll(/M([\d.-]+) ([\d.-]+)L([\d.-]+) ([\d.-]+)/g)].map((match) => match.slice(1).map(Number)),
    );
    const startXs = needles.map(([startX]) => startX!);
    const startYs = needles.map(([, startY]) => startY!);

    expect(paths).toHaveLength(3);
    expect(Math.min(...startXs)).toBeCloseTo(5, 0);
    expect(Math.max(...startXs)).toBeCloseTo(88, 0);
    expect(Math.min(...startYs)).toBeCloseTo(5, 0);
    expect(Math.max(...startYs)).toBeCloseTo(47, 0);

    const centerX = rect.x + rect.width / 2;
    const centerY = rect.y + rect.height / 2;
    needles.forEach(([startX, startY, endX, endY]) => {
      expect(Math.hypot(endX! - startX!, endY! - startY!)).toBeLessThan(7.3);
      const isOutsideX = Math.abs(endX! - centerX) > rect.width / 2;
      const isOutsideY = Math.abs(endY! - centerY) > rect.height / 2;
      const isNearCorner =
        Math.abs(startX! - centerX) > rect.width / 2 - rect.rx &&
        Math.abs(startY! - centerY) > rect.height / 2 - rect.rx;
      expect(isOutsideX || isOutsideY || isNearCorner).toBe(true);
    });
  });
});

describe('getGarlandBulbs', () => {
  it('returns whole color cycles of separate bulbs on the garland', () => {
    const bulbs = getGarlandBulbs({ rect, colorCount: 4 });

    expect(bulbs.length % 4).toBe(0);
    expect(bulbs.length).toBeGreaterThanOrEqual(12);
    bulbs.forEach(({ x, y }, index) => {
      expect(x).toBeGreaterThan(rect.x - 3);
      expect(x).toBeLessThan(rect.x + rect.width + 3);
      expect(y).toBeGreaterThan(rect.y - 3);
      expect(y).toBeLessThan(rect.y + rect.height + 3);

      const next = bulbs[(index + 1) % bulbs.length]!;
      expect(Math.hypot(next.x - x, next.y - y)).toBeGreaterThan(4);
    });
  });
});
