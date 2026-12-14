import { toUtcDateString } from '@common/utils/date';
import * as Transactions from '@models/transactions.model';
import { withTransaction } from '@services/common/with-transaction';

import { lockAccountRow } from './lock-account-row';
import { findRowsInReplayOrder } from './recompute-value-tracked-adjustments';
import { MIN_VALUATION_DAY, setAccountValueAsOf } from './set-account-value-as-of';
import { getValuationTarget, isPurchaseValuation } from './valuation-row';

/**
 * Keeps an asset's purchase valuation in step with its purchase price and date: the asset holds the
 * purchase price from the purchase date while that date is before every other valuation. A date that
 * no longer qualifies drops the row.
 */
export const syncPurchaseValuation = withTransaction(
  async ({ userId, accountId }: { userId: number; accountId: string }): Promise<void> => {
    const account = await lockAccountRow({ accountId, userId });
    if (!account) return;

    const valuations = (await findRowsInReplayOrder({ where: { accountId } })).filter((row) =>
      getValuationTarget({ transaction: row }),
    );
    const seeded = valuations.filter((row) => isPurchaseValuation({ transaction: row }));
    const firstOther = valuations.find((row) => !isPurchaseValuation({ transaction: row }));
    // With no other value the purchase value is the asset's only value, which a purchase edit keeps.
    if (!firstOther && seeded.length) return;

    const { purchasePrice, purchaseDate } = account;
    const seedDay =
      purchasePrice &&
      purchaseDate &&
      purchaseDate >= MIN_VALUATION_DAY &&
      firstOther &&
      purchaseDate < toUtcDateString(firstOther.time)
        ? purchaseDate
        : null;

    for (const row of seeded) {
      if (toUtcDateString(row.time) === seedDay) continue;
      await Transactions.deleteTransactionById({ id: row.id, userId: row.userId });
    }
    if (!seedDay || !purchasePrice) return;

    await setAccountValueAsOf({
      userId,
      accountId,
      value: purchasePrice,
      date: new Date(seedDay),
      isPurchase: true,
    });
  },
);
