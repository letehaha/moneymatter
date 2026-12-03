import { describe, expect, it } from 'vitest';

import { getAssetPurchase } from './asset-purchase';

describe('getAssetPurchase', () => {
  it('is null without a date, even with a price', () => {
    expect(getAssetPurchase({ account: { purchaseDate: null, purchasePrice: 1_000 } })).toBeNull();
  });

  it('is null with a date but no price', () => {
    expect(getAssetPurchase({ account: { purchaseDate: '2026-01-15', purchasePrice: null } })).toBeNull();
  });

  it('treats a missing price as no price', () => {
    expect(getAssetPurchase({ account: { purchaseDate: '2026-01-15', purchasePrice: undefined } })).toBeNull();
  });

  it('keeps a zero price', () => {
    expect(getAssetPurchase({ account: { purchaseDate: '2026-01-15', purchasePrice: 0 } })?.price).toBe(0);
  });

  it('reads the date as a local day', () => {
    expect(getAssetPurchase({ account: { purchaseDate: '2026-01-15', purchasePrice: 1_000 } })).toEqual({
      date: new Date(2026, 0, 15),
      price: 1_000,
    });
  });
});
