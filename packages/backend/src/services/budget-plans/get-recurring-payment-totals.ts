import { nextScheduledDate } from '@bt/shared/subscriptions/recurrence';
import { TRANSACTION_TYPES } from '@bt/shared/types';
import BudgetPlans from '@models/budget-plans.model';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import { OPEN_STATUSES } from '@services/subscriptions/ensure-next-period';
import { linkedRealPaymentsInclude } from '@services/subscriptions/get-upcoming-payments';
import { matchToleranceDays, pickNearestOpenPeriod } from '@services/subscriptions/period-match-window';
import { periodDateFields, periodNominalDate, scheduleRuleOf } from '@services/subscriptions/schedule-rule';
import { Op } from 'sequelize';

import { addUtcDays, utcInstant } from './date-ranges';
import { planAccountIds, subscriptionAmountInPlanCurrency } from './get-scheduled';

const unpaidCount = ({ subscription, start, end }: { subscription: Subscriptions; start: string; end: string }) => {
  const { periods, transactions, startDate, endDate, maxOccurrences } = subscription;
  const rule = scheduleRuleOf({ subscription });
  const open = periods.filter((period) => OPEN_STATUSES.some((status) => status === period.status));
  const latest = periods.at(-1);
  if (!open.length || !latest) return 0;

  const remaining = (maxOccurrences ?? Infinity) - periods.length;
  const tolerance = matchToleranceDays(rule);
  // Consider neighboring dates when a linked receipt falls near the period boundary.
  const until = addUtcDays({ date: end, days: 2 * tolerance });
  const projected: Pick<SubscriptionPeriods, 'dueDate' | 'nominalDueDate'>[] = [];
  let occurrence = { nominal: periodNominalDate({ period: latest }), dueDate: latest.dueDate };
  for (let count = 0; count < remaining; count += 1) {
    occurrence = nextScheduledDate({ rule, nominal: occurrence.nominal, after: occurrence.dueDate });
    if (occurrence.dueDate >= until || (endDate && occurrence.dueDate > endDate)) break;
    projected.push(periodDateFields(occurrence));
  }

  const unpaidDates = [...open, ...projected].filter(
    (period) =>
      periodNominalDate({ period }) >= startDate &&
      period.dueDate >= start &&
      period.dueDate < end &&
      (!endDate || period.dueDate <= endDate),
  );
  if (!unpaidDates.length || !transactions?.length) return unpaidDates.length;

  const matchFrom = utcInstant({ date: addUtcDays({ date: start, days: -tolerance }) });
  const matchUntil = utcInstant({ date: addUtcDays({ date: end, days: tolerance }) });
  const settledIds = new Set(periods.map((period) => period.transactionId));
  const candidates = [...periods, ...projected];
  const coveredDates = new Set<string>();
  for (const tx of transactions) {
    if (tx.time < matchFrom || tx.time >= matchUntil || settledIds.has(tx.id)) continue;
    // A confirmed manual link can exist without a settlement row. Apply the
    // same due-date window to that link, leaving the stored schedule untouched.
    const period = pickNearestOpenPeriod({ ...rule, periods: candidates, transactionTime: tx.time });
    if (period) coveredDates.add(period.dueDate);
  }

  return unpaidDates.filter(({ dueDate }) => !coveredDates.has(dueDate)).length;
};

/** Unpaid recurring payments due in the budget period, in the plan currency's minor units. */
export const getRecurringPaymentTotals = async ({
  plan,
  start,
  end,
  today,
  decimals,
  lineOf,
}: {
  plan: BudgetPlans;
  start: string;
  end: string;
  today: string;
  decimals: number;
  lineOf: (categoryId: string) => string | null;
}) => {
  const accountIds = await planAccountIds({ plan });

  const subscriptions = await Subscriptions.findAll({
    where: {
      userId: plan.userId,
      isActive: true,
      expectedAmount: { [Op.ne]: null },
      dueDate: { [Op.ne]: null },
      // The first occurrence can move from Sunday to Friday in the preceding budget period.
      startDate: { [Op.lt]: addUtcDays({ date: end, days: 2 }) },
      [Op.and]: [
        { [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: start } }] },
        {
          [Op.or]: [
            { accountId: { [Op.in]: accountIds } },
            { accountId: null, transactionType: TRANSACTION_TYPES.expense, categoryId: { [Op.ne]: null } },
          ],
        },
      ],
    },
    include: [
      linkedRealPaymentsInclude,
      {
        model: SubscriptionPeriods,
        attributes: ['subscriptionId', 'dueDate', 'nominalDueDate', 'status', 'transactionId'],
        separate: true,
        order: [['dueDate', 'ASC']],
      },
    ],
  });

  const totals = await Promise.all(
    subscriptions
      .flatMap((subscription) => {
        const { accountId, categoryId } = subscription;
        const lineId = categoryId === null ? null : lineOf(categoryId);
        return accountId !== null || lineId !== null ? [{ subscription, lineId }] : [];
      })
      .map(async ({ subscription, lineId }) => {
        const count = unpaidCount({ subscription, start, end });
        const amount = count
          ? await subscriptionAmountInPlanCurrency({ plan, subscription, amount: subscription.expectedAmount!, today })
          : null;
        return {
          type: subscription.transactionType,
          amount: (amount?.toMinorUnits({ decimals }) ?? 0) * count,
          lineId,
        };
      }),
  );
  const upcoming = { income: 0, expense: 0 };
  const expensesByLine = new Map<string, number>();
  for (const { type, amount, lineId } of totals) {
    upcoming[type] += amount;
    if (type === TRANSACTION_TYPES.expense && lineId !== null) {
      expensesByLine.set(lineId, (expensesByLine.get(lineId) ?? 0) + amount);
    }
  }
  return { upcoming, expensesByLine };
};
