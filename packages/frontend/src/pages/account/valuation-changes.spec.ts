import type { RecordId } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { valuationChanges } from './valuation-changes';

const valuation = ({ id, valueSetTo }: { id: string; valueSetTo: number | null }) => ({
  id: id as RecordId,
  valueSetTo,
});

describe('valuationChanges', () => {
  it('compares each valuation with the one before it and leaves the first out', () => {
    const changes = valuationChanges({
      valuations: [
        valuation({ id: 'first', valueSetTo: 200_000 }),
        valuation({ id: 'up', valueSetTo: 250_000 }),
        valuation({ id: 'down', valueSetTo: 225_000 }),
      ],
    });

    expect([...changes.keys()]).toEqual(['up', 'down']);
    expect(changes.get('up' as RecordId)).toEqual({ amount: 50_000, fraction: 0.25 });
    expect(changes.get('down' as RecordId)).toEqual({ amount: -25_000, fraction: -0.1 });
  });

  it('has no fraction after a value of zero', () => {
    const changes = valuationChanges({
      valuations: [valuation({ id: 'sold', valueSetTo: 0 }), valuation({ id: 'back', valueSetTo: 1_000 })],
    });

    expect(changes.get('back' as RecordId)).toEqual({ amount: 1_000, fraction: null });
  });

  it('compares the first valuation with a baseline', () => {
    const changes = valuationChanges({
      valuations: [valuation({ id: 'first', valueSetTo: 248_000 }), valuation({ id: 'next', valueSetTo: 245_000 })],
      baseline: 240_000,
    });

    expect(changes.get('first' as RecordId)).toEqual({ amount: 8_000, fraction: 8_000 / 240_000 });
    expect(changes.get('next' as RecordId)!.amount).toBe(-3_000);
  });

  it('returns nothing for a single valuation', () => {
    expect(valuationChanges({ valuations: [valuation({ id: 'only', valueSetTo: 5 })] }).size).toBe(0);
  });
});
