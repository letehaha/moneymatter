import { nextScheduledDate, type ScheduledDate } from '@bt/shared/subscriptions/recurrence';
import { SUBSCRIPTION_LINK_STATUS, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import BudgetPlans from '@models/budget-plans.model';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import { transactionsInclude } from '@models/transactions-query';
import { OPEN_STATUSES } from '@services/subscriptions/ensure-next-period';
import { matchToleranceDays, pickNearestOpenPeriod } from '@services/subscriptions/period-match-window';
import { periodNominalDate, scheduleRuleOf } from '@services/subscriptions/schedule-rule';
import { Op, col, fn } from 'sequelize';

import { addUtcDays, utcInstant } from './date-ranges';
import { planAccountIds, subscriptionAmountInPlanCurrency } from './get-scheduled';

type ForecastPeriod = {
  id: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  lineOf: (categoryId: string) => string | null;
};

export const emptyRecurringPaymentTotals = () => ({
  upcoming: { income: 0, expense: 0 },
  poolIncome: 0,
  expensesByLine: new Map<string, number>(),
});

type PeriodTotals = ReturnType<typeof emptyRecurringPaymentTotals>;

const addPayment = ({
  totals,
  type,
  amount,
  lineId,
}: {
  totals: PeriodTotals;
  type: TRANSACTION_TYPES;
  amount: number;
  lineId: string | null;
}) => {
  totals.upcoming[type] += amount;
  if (type === TRANSACTION_TYPES.income && lineId === null) totals.poolIncome += amount;
  if (type === TRANSACTION_TYPES.expense && lineId !== null) {
    totals.expensesByLine.set(lineId, (totals.expensesByLine.get(lineId) ?? 0) + amount);
  }
};

const dateWindow = ({ start, end, days }: { start: string; end: string; days: number }) => ({
  from: addUtcDays({ date: start, days: -days }),
  until: addUtcDays({ date: end, days: 2 * days }),
});

/** Load only the open schedules and the history that can affect occurrences in the requested periods. */
export const getRecurringPaymentTotals = async ({
  plan,
  periods,
  today,
  timezone,
  decimals,
}: {
  plan: BudgetPlans;
  periods: ForecastPeriod[];
  today: string;
  timezone: string;
  decimals: number;
}) => {
  const totalsByPeriod = new Map(periods.map(({ id }) => [id, emptyRecurringPaymentTotals()]));
  if (!periods.length) return totalsByPeriod;

  const start = periods[0]!.startDate;
  const end = periods.at(-1)!.endDate;
  const current = periods.find(({ isCurrent }) => isCurrent);
  const accountIds = await planAccountIds({ plan });
  const subscriptions = await Subscriptions.findAll({
    where: {
      userId: plan.userId,
      isActive: true,
      expectedAmount: { [Op.ne]: null },
      dueDate: { [Op.ne]: null },
      startDate: { [Op.lt]: addUtcDays({ date: end, days: 2 }) },
      [Op.and]: [
        { [Op.or]: [{ accountId: { [Op.in]: accountIds } }, { accountId: null, categoryId: { [Op.ne]: null } }] },
        {
          [Op.or]: [
            { endDate: null },
            { endDate: { [Op.gte]: start } },
            ...(current ? [{ transactionType: TRANSACTION_TYPES.expense }] : []),
          ],
        },
      ],
    },
    include: [
      {
        model: SubscriptionPeriods,
        attributes: ['subscriptionId', 'dueDate', 'nominalDueDate'],
        where: { status: { [Op.in]: OPEN_STATUSES }, dueDate: { [Op.lt]: end } },
        required: true,
      },
    ],
  });
  const schedules = subscriptions
    .filter(
      ({ accountId, categoryId }) =>
        accountId !== null || (categoryId !== null && periods.some(({ lineOf }) => lineOf(categoryId) !== null)),
    )
    .map((subscription) => {
      const rule = scheduleRuleOf({ subscription });
      const days = matchToleranceDays(rule);
      const windows = [dateWindow({ start, end, days })];
      if (current && subscription.transactionType === TRANSACTION_TYPES.expense) {
        for (const { dueDate } of subscription.periods) {
          if (dueDate < start) windows.push(dateWindow({ start: dueDate, end: dueDate, days }));
        }
      }
      return { subscription, rule, days, windows };
    });
  if (!schedules.length) return totalsByPeriod;

  const [counts, linked] = await Promise.all([
    // The cap uses all stored periods, and a rescheduled open period can precede the latest closed one.
    SubscriptionPeriods.findAll({
      attributes: ['subscriptionId', [fn('COUNT', col('id')), 'count'], [fn('MAX', col('dueDate')), 'latest']],
      where: { subscriptionId: { [Op.in]: schedules.map(({ subscription }) => subscription.id) } },
      group: ['subscriptionId'],
      raw: true,
    }) as unknown as Promise<{ subscriptionId: string; count: string; latest: string | Date }[]>,
    Subscriptions.findAll({
      attributes: ['id'],
      where: {
        [Op.or]: schedules.flatMap(({ subscription, windows }) =>
          windows.map(({ from, until }) => ({
            id: subscription.id,
            '$transactions.time$': { [Op.gte]: utcInstant({ date: from }), [Op.lt]: utcInstant({ date: until }) },
          })),
        ),
      },
      include: [
        transactionsInclude({
          planned: 'include',
          required: true,
          through: { attributes: [], where: { status: SUBSCRIPTION_LINK_STATUS.active } },
          attributes: [
            'id',
            'time',
            'isPlanned',
            'transactionType',
            'refAmount',
            'accountId',
            'categoryId',
            'transferNature',
            'externalData',
          ],
        }),
      ],
    }),
  ]);

  const scheduleState = new Map(
    counts.map(({ subscriptionId, count, latest }) => [
      subscriptionId,
      { count: Number(count), latest: toUtcDateString(latest) },
    ]),
  );
  const payments = new Map(linked.map(({ id, transactions }) => [id, transactions]));
  const historyWhere = schedules.flatMap(({ subscription, days, windows }) => {
    const latest = scheduleState.get(subscription.id)?.latest;
    const missingLatest = latest && !subscription.periods.some(({ dueDate }) => dueDate === latest);
    const matches = payments.get(subscription.id) ?? [];
    const dueDates = matches.some(({ isPlanned }) => !isPlanned)
      ? windows.map(({ from, until }) => ({
          dueDate: { [Op.gte]: addUtcDays({ date: from, days: -days }), [Op.lt]: until },
        }))
      : [];
    const realIds = matches.filter(({ isPlanned }) => !isPlanned).map(({ id }) => id);
    if (!dueDates.length && !realIds.length && !missingLatest) return [];
    return [
      {
        subscriptionId: subscription.id,
        [Op.or]: [
          ...dueDates,
          ...(missingLatest ? [{ dueDate: latest }] : []),
          ...(realIds.length ? [{ transactionId: { [Op.in]: realIds } }] : []),
        ],
      },
    ];
  });
  const history = historyWhere.length
    ? await SubscriptionPeriods.findAll({
        attributes: ['subscriptionId', 'dueDate', 'nominalDueDate', 'transactionId'],
        where: { [Op.or]: historyWhere },
      })
    : [];
  const historyBySubscription = Map.groupBy(history, ({ subscriptionId }) => subscriptionId);

  await Promise.all(
    schedules.map(async ({ subscription, rule, days }) => {
      const { id, periods: open, startDate, endDate, maxOccurrences, transactionType: type } = subscription;
      const stored = [...open, ...(historyBySubscription.get(id) ?? [])];
      const state = scheduleState.get(id);
      const latest = stored.find(({ dueDate }) => dueDate === state?.latest);
      if (!state || !latest) return;

      let occurrence = { nominal: periodNominalDate({ period: latest }), dueDate: latest.dueDate };
      const projected: ScheduledDate[] = [];
      const until = addUtcDays({ date: end, days: 2 * days });
      for (let count = state.count; count < (maxOccurrences ?? Infinity); count += 1) {
        occurrence = nextScheduledDate({ rule, nominal: occurrence.nominal, after: occurrence.dueDate });
        if (occurrence.dueDate >= until || (endDate && occurrence.dueDate > endDate)) break;
        projected.push(occurrence);
      }
      const settledIds = new Set(stored.map(({ transactionId }) => transactionId));
      const coveredDates = new Set<string>();
      const linkedPayments = payments.get(id) ?? [];
      const candidates = [...stored, ...projected];
      const plannedByDate = Map.groupBy(
        linkedPayments.filter(
          (tx) =>
            tx.isPlanned &&
            accountIds.includes(tx.accountId) &&
            tx.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer &&
            !tx.externalData?.balanceAdjustment,
        ),
        ({ time }) => toZonedDateString({ date: time, timezone }),
      );
      for (const tx of linkedPayments) {
        if (tx.isPlanned || settledIds.has(tx.id)) continue;
        const nearest = pickNearestOpenPeriod({
          ...rule,
          periods: candidates,
          transactionTime: tx.time,
        });
        if (nearest) coveredDates.add(nearest.dueDate);
      }

      let estimate: number | null | undefined;
      for (const { nominal, dueDate } of [
        ...open.map((period) => ({ nominal: periodNominalDate({ period }), dueDate: period.dueDate })),
        ...projected.filter((entry) => entry.dueDate >= start),
      ]) {
        if (nominal < startDate || (endDate && dueDate > endDate) || coveredDates.has(dueDate)) continue;
        const period =
          dueDate < start && type === TRANSACTION_TYPES.expense
            ? current
            : periods.find((candidate) => candidate.startDate <= dueDate && dueDate < candidate.endDate);
        if (!period) continue;
        const lineId = subscription.categoryId === null ? null : period.lineOf(subscription.categoryId);
        if (subscription.accountId === null && lineId === null) continue;
        const totals = totalsByPeriod.get(period.id)!;
        const planned = plannedByDate.get(dueDate);
        if (planned) {
          for (const tx of planned) {
            addPayment({
              totals,
              type: tx.transactionType,
              amount: tx.refAmount.toMinorUnits({ decimals }),
              lineId: tx.categoryId === null ? null : period.lineOf(tx.categoryId),
            });
          }
          continue;
        }
        if (estimate === undefined) {
          const amount = await subscriptionAmountInPlanCurrency({
            plan,
            subscription,
            amount: subscription.expectedAmount!,
            today,
          });
          estimate = amount?.toMinorUnits({ decimals }) ?? null;
        }
        if (estimate !== null) addPayment({ totals, type, amount: estimate, lineId });
      }
    }),
  );
  return totalsByPeriod;
};
