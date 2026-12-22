import { ACCOUNT_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { endOfUtcDay, toUtcDateString } from '@common/utils/date';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import * as Transactions from '@models/transactions.model';
import { withTransaction } from '@services/common/with-transaction';
import { Op } from 'sequelize';

import { createBalanceAdjustmentTransaction } from './balance-adjustment';
import { lockAccountRow } from './lock-account-row';
import { findRowsInReplayOrder, recomputeValueTrackedAdjustments } from './recompute-value-tracked-adjustments';
import { getValuationTarget, setValuationTarget } from './valuation-row';

export const MIN_VALUATION_DAY = '2000-01-01';

/** Rejects a valuation a value-tracked account can't hold. Callers with side effects run it first. */
export const assertValuationAllowed = ({ value, date }: { value: Money; date: Date }) => {
  if (value.isNegative()) {
    throw new ValidationError({ message: t({ key: 'accounts.valueTrackedNegativeValue' }) });
  }
  const day = toUtcDateString(date);
  if (day < MIN_VALUATION_DAY) {
    throw new ValidationError({ message: t({ key: 'accounts.valuationDateTooEarly' }) });
  }
  // Tomorrow in UTC is still today in timezones ahead of UTC.
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (day > toUtcDateString(tomorrow)) {
    throw new ValidationError({ message: t({ key: 'accounts.valuationDateInFuture' }) });
  }
};

/**
 * Pins a value-tracked account to `value` at the end of `date`'s UTC day: that day's valuation
 * row is updated, or created at 12:00 UTC, and the replay re-derives every valuation's amount.
 * `value` is in the account currency, already rounded to its decimals. `isPurchase` marks the row as
 * the purchase valuation; any other set takes the date's row over from the purchase sync.
 */
export const setAccountValueAsOf = withTransaction(
  async ({
    userId,
    accountId,
    value,
    date,
    note,
    isPurchase = false,
  }: {
    userId: number;
    accountId: string;
    value: Money;
    date: Date;
    note?: string;
    isPurchase?: boolean;
  }): Promise<{ transaction: Transactions.default; currentBalance: Money }> => {
    const account = await findOrThrowNotFound({
      query: lockAccountRow({ accountId, userId }),
      message: t({ key: 'accounts.accountNotFound' }),
    });
    if (account.type !== ACCOUNT_TYPES.system) {
      throw new ValidationError({ message: t({ key: 'transactions.manualOnConnectedAccount' }) });
    }

    assertValuationAllowed({ value, date });

    const day = toUtcDateString(date);
    const dayStart = new Date(`${day}T00:00:00.000Z`);
    const dayRows = await findRowsInReplayOrder({
      where: { accountId, time: { [Op.between]: [dayStart, endOfUtcDay({ date: dayStart })] } },
    });
    const valuations = dayRows.filter((row) => getValuationTarget({ transaction: row }));
    let valuation = valuations.pop();

    // A restored valuation can share its date with a newer one; the date keeps only the row being set.
    for (const row of valuations) {
      await Transactions.deleteTransactionById({ id: row.id, userId: row.userId, trash: true });
    }

    if (!valuation) {
      valuation = await createBalanceAdjustmentTransaction({
        userId,
        accountId,
        amountDelta: Money.zero(),
        target: value,
        time: new Date(`${day}T12:00:00.000Z`),
        note,
      });
    }
    valuation.externalData = setValuationTarget({ externalData: valuation.externalData, target: value, isPurchase });
    if (note !== undefined) valuation.note = note;
    await valuation.save({ hooks: false });

    await recomputeValueTrackedAdjustments({ accountId });
    await valuation.reload();
    await account.reload();

    return { transaction: valuation, currentBalance: account.currentBalance };
  },
);
