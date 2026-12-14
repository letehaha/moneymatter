import { RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { BudgetPlanScheduled, BudgetPlanScheduledItem } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import Accounts from '@models/accounts.model';
import BudgetPlanAccounts from '@models/budget-plan-accounts.model';
import BudgetPlans from '@models/budget-plans.model';
import Payees from '@models/payees.model';
import Subscriptions from '@models/subscriptions.model';
import { findTransactions } from '@models/transactions-query';
import { scheduleInclude } from '@services/subscriptions/get-upcoming-payments';
import { convertOccurrences, getRecurringOccurrences } from '@services/subscriptions/recurring-occurrences';
import { Op } from 'sequelize';

import { addUtcDays, utcInstant } from './date-ranges';
import { findPlan } from './find-plan';
import { ensurePeriods } from './periods/ensure-periods';
import { loadLineOwnerResolver } from './validate-line-categories';

const EMPTY: BudgetPlanScheduled = {
  items: [],
  outflows: { total: 0, count: 0 },
  inflows: { total: 0, count: 0 },
  nextDate: null,
};

const signed = ({ amount, type }: { amount: Money; type: TRANSACTION_TYPES }): Money =>
  type === TRANSACTION_TYPES.expense ? amount.negate() : amount;

const totals = ({ items }: { items: BudgetPlanScheduledItem[] }) =>
  items.reduce((sum, item) => ({ total: sum.total.add(Money.fromDecimal(item.amount)), count: sum.count + 1 }), {
    total: Money.zero(),
    count: 0,
  });

export const planAccountIds = async ({ plan }: { plan: BudgetPlans }): Promise<string[]> =>
  (
    await BudgetPlanAccounts.findAll({
      where: { planId: plan.id },
      attributes: ['accountId'],
      include: [{ model: Accounts, attributes: [], where: { userId: plan.userId, excludeFromStats: false } }],
    })
  ).map((row) => row.accountId);

export const findPlanSubscriptions = ({ plan, accountIds }: { plan: BudgetPlans; accountIds: string[] }) =>
  Subscriptions.findAll({
    where: {
      userId: plan.userId,
      isActive: true,
      expectedAmount: { [Op.ne]: null },
      accountId: { [Op.or]: [{ [Op.in]: accountIds }, { [Op.is]: null }] },
    },
    include: scheduleInclude,
  });

/**
 * Subscription occurrences and planned transactions dated in the period, from
 * today on. A subscription counts when it is paid from an attached account, or
 * has no account and its category falls under a plan line.
 */
export const getScheduled = async ({
  userId,
  planId,
  periodId,
  timezone,
}: {
  userId: number;
  planId: RecordId;
  periodId: RecordId;
  timezone: string;
}): Promise<BudgetPlanScheduled> => {
  const plan = await findPlan({ planId, userId });

  const today = toZonedDateString({ date: new Date(), timezone });
  const period = (await ensurePeriods({ plan, today })).find((entry) => entry.id === periodId);
  if (!period) throw new NotFoundError({ message: t({ key: 'budgetPlans.periodNotFound' }) });

  const start = toUtcDateString(period.startDate);
  const until = toUtcDateString(period.endDate);
  if (until <= today) return EMPTY;
  const from = start > today ? start : today;

  const [accountIds, { ownerOf: lineOf }] = await Promise.all([
    planAccountIds({ plan }),
    loadLineOwnerResolver({ plan, start }),
  ]);
  const lineOfCategory = ({ categoryId }: { categoryId: string | null }) =>
    categoryId === null ? null : lineOf(categoryId);

  const plannedNearby = await findTransactions({
    planned: 'only',
    access: { creator: plan.userId },
    balanceAdjustments: 'exclude',
    transfers: 'exclude',
    completeness: 'all',
    where: {
      accountId: { [Op.in]: accountIds },
      // A day of padding each side covers any zone offset; the local date below decides.
      time: {
        [Op.gte]: utcInstant({ date: addUtcDays({ date: from, days: -1 }) }),
        [Op.lt]: utcInstant({ date: addUtcDays({ date: until, days: 1 }) }),
      },
    },
    include: [{ model: Payees, attributes: ['name'] }],
  });

  const planned = plannedNearby
    .map((tx) => ({ tx, date: toZonedDateString({ date: tx.time, timezone }) }))
    .filter(({ date }) => date >= from && date < until);

  const occurrences = await getRecurringOccurrences({
    userId: plan.userId,
    from,
    to: addUtcDays({ date: until, days: -1 }),
    timezone,
    coveringPlannedIds: planned.map(({ tx }) => tx.id),
  });

  const attachedAccountIds = new Set(accountIds);
  const subscriptionItems = (
    await convertOccurrences({
      userId: plan.userId,
      occurrences: occurrences.filter(({ accountId, categoryId }) =>
        accountId === null ? lineOfCategory({ categoryId }) !== null : attachedAccountIds.has(accountId),
      ),
      timezone,
      quoteCode: plan.currencyCode,
    })
  ).map(
    (occurrence): BudgetPlanScheduledItem => ({
      source: 'subscription',
      id: occurrence.subscriptionId,
      name: occurrence.name,
      date: occurrence.date,
      amount: signed({ amount: occurrence.refAmount, type: occurrence.transactionType }).toNumber(),
      currencyCode: occurrence.currencyCode,
      nativeAmount: signed({ amount: occurrence.amount, type: occurrence.transactionType }).toNumber(),
      categoryId: occurrence.categoryId,
      lineId: lineOfCategory({ categoryId: occurrence.categoryId }),
      accountId: occurrence.accountId,
    }),
  );

  const plannedItems = planned.map(
    ({ tx, date }): BudgetPlanScheduledItem => ({
      source: 'planned',
      id: tx.id,
      name: tx.payee?.name || tx.note || '',
      date,
      amount: signed({ amount: tx.refAmount, type: tx.transactionType }).toNumber(),
      currencyCode: tx.currencyCode,
      nativeAmount: signed({ amount: tx.amount, type: tx.transactionType }).toNumber(),
      categoryId: tx.categoryId,
      lineId: lineOfCategory({ categoryId: tx.categoryId }),
      accountId: tx.accountId,
    }),
  );

  const items = [...subscriptionItems, ...plannedItems].toSorted(
    (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
  );
  const outflows = totals({ items: items.filter((item) => item.amount < 0) });
  const inflows = totals({ items: items.filter((item) => item.amount >= 0) });

  return {
    items,
    outflows: { total: outflows.total.toNumber(), count: outflows.count },
    inflows: { total: inflows.total.toNumber(), count: inflows.count },
    nextDate: items[0]?.date ?? null,
  };
};
