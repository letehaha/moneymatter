import { type ACCOUNT_CATEGORIES, ACCOUNT_TYPES, getAccountCategoryMeta } from '@bt/shared/types';
import { toUtcDateString } from '@common/utils/date';
import AccountGrouping from '@models/accounts-groups/account-grouping.model';
import type Accounts from '@models/accounts.model';
import { findTransactions } from '@models/transactions-query';
import { withTransaction } from '@services/common/with-transaction';

import { readReplayRows, signedAmount } from './recompute-value-tracked-adjustments';
import { setAccountValueAsOf } from './set-account-value-as-of';
import { clearValuationTarget, getValuationTarget, isBalanceAdjustmentRow, setValuationTarget } from './valuation-row';

/**
 * Runs once `account` is saved with its new category. Into a value-tracked category the last
 * balance adjustment of each UTC date becomes a valuation of the balance that date ends at, so
 * the replay keeps every amount; out of one the targets go and the rows stay as fixed adjustments.
 */
export const applyValueTrackedCategoryChange = withTransaction(
  async ({ account, prevCategory }: { account: Accounts; prevCategory: ACCOUNT_CATEGORIES }) => {
    const wasValueTracked = getAccountCategoryMeta({ category: prevCategory }).valueTracked;
    const isValueTracked = getAccountCategoryMeta({ category: account.accountCategory }).valueTracked;
    if (wasValueTracked === isValueTracked) return;

    if (!isValueTracked) {
      const rows = await findTransactions({
        planned: 'include',
        access: 'unscoped-internal',
        balanceAdjustments: 'include',
        completeness: 'all',
        paranoid: false,
        where: { accountId: account.id },
      });
      for (const row of rows.filter((transaction) => getValuationTarget({ transaction }))) {
        await clearValuationTarget({ transaction: row });
      }
      return;
    }

    await AccountGrouping.destroy({ where: { accountId: account.id } });
    if (account.type !== ACCOUNT_TYPES.system) return;

    const today = toUtcDateString(new Date());
    let running = account.initialBalance;
    let valueThroughToday = running;
    let hasTodayValuation = false;

    const replay = await readReplayRows({ accountId: account.id, isPinned: isBalanceAdjustmentRow });

    for (const [index, { row, day, pinned }] of replay.entries()) {
      running = running.add(signedAmount({ transaction: row }));
      if (day <= today) valueThroughToday = running;
      // Adjustments sort last within their date, so only the date's final one becomes its valuation.
      if (!pinned || replay[index + 1]?.day === day) continue;

      hasTodayValuation ||= day === today;
      row.externalData = setValuationTarget({ externalData: row.externalData, target: running });
      await row.save({ hooks: false });
    }

    if (!hasTodayValuation) {
      await setAccountValueAsOf({
        userId: account.userId,
        accountId: account.id,
        value: valueThroughToday,
        date: new Date(),
      });
    }
  },
);
