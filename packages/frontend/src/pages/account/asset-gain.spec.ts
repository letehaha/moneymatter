import { describe, expect, it } from 'vitest';

import { assetGain, assetGainRows } from './asset-gain';

const DECIMALS = 2;

describe('assetGain', () => {
  it('returns null without a purchase price', () => {
    expect(assetGain({ value: 100, purchasePrice: null, otherPurchaseCosts: 50, decimals: DECIMALS })).toBeNull();
  });

  it('measures the gain against the price, and against the total cost when other costs are set', () => {
    expect(assetGain({ value: 12_000, purchasePrice: 10_000, otherPurchaseCosts: 1_000, decimals: DECIMALS })).toEqual({
      onPrice: { cost: 10_000, gain: 2_000, fraction: 0.2 },
      onTotalCost: { cost: 11_000, gain: 1_000, fraction: 1_000 / 11_000 },
    });
  });

  it('leaves the total cost out when other costs are not set', () => {
    expect(assetGain({ value: 12_000, purchasePrice: 10_000, otherPurchaseCosts: null, decimals: DECIMALS })).toEqual({
      onPrice: { cost: 10_000, gain: 2_000, fraction: 0.2 },
      onTotalCost: null,
    });
  });

  it('reports a loss as a negative gain', () => {
    const result = assetGain({ value: 8_000, purchasePrice: 10_000, otherPurchaseCosts: 500, decimals: DECIMALS });

    expect(result?.onPrice).toEqual({ cost: 10_000, gain: -2_000, fraction: -0.2 });
    expect(result?.onTotalCost?.gain).toBe(-2_500);
  });

  it('has no percentage for a zero price', () => {
    const result = assetGain({ value: 5_000, purchasePrice: 0, otherPurchaseCosts: 0, decimals: DECIMALS });

    expect(result?.onPrice).toEqual({ cost: 0, gain: 5_000, fraction: null });
    expect(result?.onTotalCost?.fraction).toBeNull();
  });

  it('rounds float noise in the total cost and the gain away', () => {
    const result = assetGain({ value: 0.3, purchasePrice: 0.1, otherPurchaseCosts: 0.2, decimals: DECIMALS });

    expect(result?.onTotalCost).toEqual({ cost: 0.3, gain: 0, fraction: 0 });
  });
});

describe('assetGainRows', () => {
  it('has no rows without a purchase price', () => {
    expect(assetGainRows({ gain: null })).toEqual([]);
  });

  it('lists the total cost row first when other costs are set', () => {
    const rows = assetGainRows({
      gain: assetGain({ value: 12_000, purchasePrice: 10_000, otherPurchaseCosts: 1_000, decimals: DECIMALS }),
    });

    expect(rows).toEqual([
      {
        labelKey: 'pages.account.asset.gain.vsTotalCost',
        cost: 11_000,
        gain: 1_000,
        fraction: 1_000 / 11_000,
        tone: 'up',
      },
      { labelKey: 'pages.account.asset.gain.vsPurchasePrice', cost: 10_000, gain: 2_000, fraction: 0.2, tone: 'up' },
    ]);
  });

  it('has only the purchase price row when other costs are not set', () => {
    const rows = assetGainRows({
      gain: assetGain({ value: 12_000, purchasePrice: 10_000, otherPurchaseCosts: null, decimals: DECIMALS }),
    });

    expect(rows.map((row) => row.labelKey)).toEqual(['pages.account.asset.gain.vsPurchasePrice']);
  });

  it('is flat for a zero gain', () => {
    const [row] = assetGainRows({
      gain: assetGain({ value: 10_000, purchasePrice: 10_000, otherPurchaseCosts: null, decimals: DECIMALS }),
    });

    expect(row).toMatchObject({ gain: 0, fraction: 0, tone: 'flat' });
  });

  it('is flat for float noise below the currency decimals', () => {
    const value = 10_000.3;
    const purchasePrice = 10_000.1 + 0.2;
    expect(value - purchasePrice).toBeLessThan(0);

    const [row] = assetGainRows({
      gain: assetGain({ value, purchasePrice, otherPurchaseCosts: null, decimals: DECIMALS }),
    });

    expect(row).toMatchObject({ gain: 0, fraction: 0, tone: 'flat' });
  });

  it('loses the whole price at a value of zero', () => {
    const rows = assetGainRows({
      gain: assetGain({ value: 0, purchasePrice: 10_000, otherPurchaseCosts: 500, decimals: DECIMALS }),
    });

    expect(rows).toMatchObject([
      { cost: 10_500, gain: -10_500, fraction: -1, tone: 'down' },
      { cost: 10_000, gain: -10_000, fraction: -1, tone: 'down' },
    ]);
  });

  it('has no percentage for a negative price or total cost', () => {
    const rows = assetGainRows({
      gain: assetGain({ value: 100, purchasePrice: -50, otherPurchaseCosts: -20, decimals: DECIMALS }),
    });

    expect(rows).toMatchObject([
      { cost: -70, gain: 170, fraction: null, tone: 'up' },
      { cost: -50, gain: 150, fraction: null, tone: 'up' },
    ]);
  });
});
