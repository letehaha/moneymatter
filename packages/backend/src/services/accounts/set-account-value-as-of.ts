import { ACCOUNT_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { endOfUtcDay, toUtcDateString } from '@common/utils/date';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { findTransactions } from '@models/transactions-query';
import * as Transactions from '@models/transactions.model';
import { withTransaction } from '@services/common/with-transaction';
import { Op } from 'sequelize';

import { createBalanceAdjustmentTransaction } from './balance-adjustment';
import { lockAccountRow } from './lock-account-row';
import { recomputeValueTrackedAdjustments } from './recompute-value-tracked-adjustments';
import { getValuationTarget, setValuationTarget } from './valuation-row';

const MIN_VALUATION_DAY = '2000-01-01';

/**
 * Pins a value-tracked account to `value` at the end of `date`'s UTC day: that day's valuation
 * row is updated, or created at 12:00 UTC, and the replay re-derives every valuation's amount.
 * `value` is in the account currency, already rounded to its decimals.
 */
export const setAccountValueAsOf = withTransaction(
  async ({
    userId,
    accountId,
    value,
    date,
    note,
  }: {
    userId: number;
    accountId: string;
    value: Money;
    date: Date;
    note?: string;
  }): Promise<{ transaction: Transactions.default; currentBalance: Money }> => {
    const account = await findOrThrowNotFound({
      query: lockAccountRow({ accountId, userId }),
      message: t({ key: 'accounts.accountNotFound' }),
    });
    if (account.type !== ACCOUNT_TYPES.system) {
      throw new ValidationError({ message: t({ key: 'transactions.manualOnConnectedAccount' }) });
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

    const dayStart = new Date(`${day}T00:00:00.000Z`);
    const dayRows = await findTransactions({
      planned: 'exclude',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      completeness: 'all',
      where: { accountId, time: { [Op.between]: [dayStart, endOfUtcDay({ date: dayStart })] } },
      order: [
        ['time', 'ASC'],
        ['createdAt', 'ASC'],
        ['id', 'ASC'],
      ],
    });
    const valuations = dayRows.filter((row) => getValuationTarget({ transaction: row }));
    let valuation = valuations.pop();

    // A restored valuation can share its date with a newer one; the date keeps only the row being set.
    for (const row of valuations) {
      await Transactions.deleteTransactionById({ id: row.id, userId: row.userId, trash: true });
    }

    if (valuation) {
      valuation.externalData = setValuationTarget({ externalData: valuation.externalData, target: value });
      if (note !== undefined) valuation.note = note;
      await valuation.save({ hooks: false });
    } else {
      valuation = await createBalanceAdjustmentTransaction({
        userId,
        accountId,
        amountDelta: Money.zero(),
        target: value,
        time: new Date(`${day}T12:00:00.000Z`),
        note,
      });
    }

    await recomputeValueTrackedAdjustments({ accountId });
    await valuation.reload();
    await account.reload();

    return { transaction: valuation, currentBalance: account.currentBalance };
  },
);
