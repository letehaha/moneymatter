import { fromValuationDatePayload } from '@/common/utils/valuation-dates';
import type { AccountModel } from '@bt/shared/types';
import { isBefore } from 'date-fns';

export interface AssetPurchase {
  date: Date;
  price: number;
}

/** An asset's purchase, known only when both its price and its date are set. */
export const getAssetPurchase = ({
  account,
}: {
  account: Partial<Pick<AccountModel, 'purchaseDate' | 'purchasePrice'>>;
}): AssetPurchase | null =>
  account.purchaseDate && account.purchasePrice != null
    ? { date: fromValuationDatePayload({ value: account.purchaseDate }), price: account.purchasePrice }
    : null;

/** The purchase, when it opens the value history: only one dated before the first valuation does. */
export const getLeadingPurchase = ({
  purchase,
  firstValuationDate,
}: {
  purchase?: AssetPurchase | null;
  firstValuationDate: Date;
}): AssetPurchase | null => (purchase && isBefore(purchase.date, firstValuationDate) ? purchase : null);
