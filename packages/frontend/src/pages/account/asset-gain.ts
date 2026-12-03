import { roundToDecimals } from '@/js/helpers';

export interface GainOnCost {
  cost: number;
  /** Rounded to the currency's decimals, so float noise never reads as a gain or a loss. */
  gain: number;
  /** `null` when the cost is not positive. */
  fraction: number | null;
}

export interface AssetGain {
  onPrice: GainOnCost;
  /** Set only when other purchase costs are. */
  onTotalCost: GainOnCost | null;
}

export type GainTone = 'up' | 'down' | 'flat';

export interface AssetGainRow extends GainOnCost {
  labelKey: 'pages.account.asset.gain.vsTotalCost' | 'pages.account.asset.gain.vsPurchasePrice';
  tone: GainTone;
}

/** Gain of an asset's current value over what was paid for it. */
export const assetGain = ({
  value,
  purchasePrice,
  otherPurchaseCosts,
  decimals,
}: {
  value: number;
  purchasePrice: number | null;
  otherPurchaseCosts: number | null;
  decimals: number;
}): AssetGain | null => {
  if (purchasePrice == null) return null;

  const gainOn = ({ cost }: { cost: number }): GainOnCost => {
    const gain = roundToDecimals({ value: value - cost, decimals });
    return { cost, gain, fraction: cost > 0 ? gain / cost : null };
  };

  return {
    onPrice: gainOn({ cost: purchasePrice }),
    onTotalCost:
      otherPurchaseCosts == null
        ? null
        : gainOn({ cost: roundToDecimals({ value: purchasePrice + otherPurchaseCosts, decimals }) }),
  };
};

const gainTone = ({ amount }: { amount: number }): GainTone => {
  if (amount > 0) return 'up';
  if (amount < 0) return 'down';
  return 'flat';
};

/** Rows of the gain block: against the total cost first when it is set, then against the purchase price. */
export const assetGainRows = ({ gain }: { gain: AssetGain | null }): AssetGainRow[] => {
  if (!gain) return [];
  const rows = [
    ...(gain.onTotalCost ? [{ labelKey: 'pages.account.asset.gain.vsTotalCost' as const, ...gain.onTotalCost }] : []),
    { labelKey: 'pages.account.asset.gain.vsPurchasePrice' as const, ...gain.onPrice },
  ];
  return rows.map((row) => ({ ...row, tone: gainTone({ amount: row.gain }) }));
};
