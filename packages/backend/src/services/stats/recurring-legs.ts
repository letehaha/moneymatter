import { type LegFilters, legMatchesFilters } from '@bt/shared/transactions/leg-filters';
import { RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { zonedDayStart } from '@common/utils/date';
import Accounts from '@models/accounts.model';
import { getLoanOccurrences, loanRefPrincipal } from '@services/loans/get-loan-occurrences.service';
import { convertOccurrences, getRecurringOccurrences } from '@services/subscriptions/recurring-occurrences';
import { Op } from 'sequelize';

import type { CategoryAllocationLeg } from './category-allocation';
import { type StatsScopeFilters, matchesStatsScope } from './stats-scope-filters';

/**
 * One leg per projected subscription or loan payment in `[from, to]`, scoped like the report's
 * real rows. A loan that keeps its principal out of spending adds only the interest. Leg ids are
 * not UUIDs, so they never match a real transaction.
 */
export const recurringLegs = async ({
  userId,
  from,
  to,
  timezone,
  decimals,
  coveringPlannedIds,
  transactionTypes,
  accountId,
  accountIds,
  payeeIds,
  excludedPayeeIds,
  filters,
}: Omit<StatsScopeFilters, 'tagIds' | 'excludedTagIds'> & {
  userId: number;
  from?: string;
  to: string;
  timezone: string;
  decimals: number;
  /** Pending planned rows the report counts: an occurrence one of them is linked to is dropped. */
  coveringPlannedIds: RecordId[];
  transactionTypes: readonly TRANSACTION_TYPES[];
  /** Expanded category ids and tag filters, as the report applies them to real legs. */
  filters: LegFilters;
}): Promise<CategoryAllocationLeg[]> => {
  const [subscriptionOccurrences, loanOccurrences] = await Promise.all([
    getRecurringOccurrences({ userId, from, to, timezone, coveringPlannedIds }),
    getLoanOccurrences({ userId, from, to, timezone }),
  ]);
  const occurrences = [...subscriptionOccurrences, ...loanOccurrences].filter((occurrence) =>
    transactionTypes.includes(occurrence.transactionType),
  );

  const usedAccountIds = [...new Set(occurrences.flatMap((occurrence) => occurrence.accountId ?? []))];
  const hiddenAccountIds = new Set(
    usedAccountIds.length
      ? (
          await Accounts.findAll({
            where: { id: { [Op.in]: usedAccountIds }, excludeFromStats: true },
            attributes: ['id'],
          })
        ).map((account) => account.id)
      : [],
  );
  const onVisibleAccount = (occurrence: { accountId: RecordId | null }) =>
    occurrence.accountId === null || !hiddenAccountIds.has(occurrence.accountId);

  const inScope = occurrences.filter(
    (occurrence) =>
      onVisibleAccount(occurrence) &&
      matchesStatsScope({ row: occurrence, accountId, accountIds, payeeIds, excludedPayeeIds }) &&
      legMatchesFilters({ leg: occurrence, filters }),
  );

  return (await convertOccurrences({ userId, occurrences: inScope, timezone })).flatMap((occurrence) => {
    const { refAmount } = occurrence;
    const spent =
      occurrence.subscriptionId === null && !occurrence.countPrincipalAsSpending
        ? refAmount.subtract(loanRefPrincipal({ occurrence, decimals }))
        : refAmount;
    if (spent.isZero()) return [];
    return [
      {
        transactionId: `recurring:${occurrence.subscriptionId ?? occurrence.loanId}:${occurrence.dueDate}`,
        categoryId: occurrence.categoryId,
        minor: spent.toMinorUnits({ decimals }),
        time: zonedDayStart({ day: occurrence.date, timezone }),
        transactionType: occurrence.transactionType,
        tagIds: occurrence.tagIds,
      },
    ];
  });
};
