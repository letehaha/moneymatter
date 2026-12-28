import { nextScheduledDate, type ScheduledDate } from '@bt/shared/subscriptions/recurrence';
import { RecordId, SUBSCRIPTION_LINK_STATUS, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { toZonedDateString } from '@common/utils/date';
import BudgetPlans from '@models/budget-plans.model';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import { transactionsInclude } from '@models/transactions-query';
import { OPEN_STATUSES } from '@services/subscriptions/ensure-next-period';
import { matchToleranceDays, pickNearestOpenPeriod } from '@services/subscriptions/period-match-window';
import { convertSubscriptionAmount } from '@services/subscriptions/recurring-occurrences';
import { periodNominalDate, scheduleRuleOf } from '@services/subscriptions/schedule-rule';
import { Op, literal } from 'sequelize';

import { addUtcDays, utcInstant } from './date-ranges';
import type { FoldedPeriodView } from './fold/fold-plan';
import { planSubscriptionsWhere } from './get-scheduled';

type ForecastPeriod = Pick<FoldedPeriodView, 'period'> & { lineOf: (categoryId: string | null) => string | null };
type ScheduledItem = { subscriptionId: string; name: string; date: string; transactionId?: RecordId };

export const emptyRecurringPaymentTotals = () => ({
  upcoming: { income: 0, expense: 0 },
  scheduled: { income: 0, expense: 0 },
  scheduledItems: [] as (ScheduledItem & { type: TRANSACTION_TYPES; amount: number })[],
  poolIncome: 0,
  expensesByLine: new Map<string, number>(),
  /** Signed net of planned payments excluded from stats: counts in the closing balance, never in income or spending. */
  excludedNet: 0,
});

export type PeriodTotals = ReturnType<typeof emptyRecurringPaymentTotals>;
export type RecurringTotalsByPeriod = Map<string, PeriodTotals>;

const addPayment = ({
  totals,
  type,
  amount,
  lineId,
  stillDue,
  item,
}: {
  totals: PeriodTotals;
  type: TRANSACTION_TYPES;
  amount: number;
  lineId: string | null;
  stillDue: boolean;
  item?: ScheduledItem;
}) => {
  totals.upcoming[type] += amount;
  if (stillDue) {
    totals.scheduled[type] += amount;
    if (item) totals.scheduledItems.push({ ...item, type, amount });
  }
  if (type === TRANSACTION_TYPES.income && lineId === null) totals.poolIncome += amount;
  if (type === TRANSACTION_TYPES.expense && lineId !== null) {
    totals.expensesByLine.set(lineId, (totals.expensesByLine.get(lineId) ?? 0) + amount);
  }
};

const dateWindow = ({ start, end, days }: { start: string; end: string; days: number }) => ({
  from: addUtcDays({ date: start, days: -days }),
  until: addUtcDays({ date: end, days: 2 * days }),
});

const PERIODS_FOR_SUBSCRIPTION = `FROM "SubscriptionPeriods" p WHERE p."subscriptionId" = "Subscriptions".id`;

/** Load only the open schedules and the history that can affect occurrences in the requested periods. */
export const getRecurringPaymentTotals = async ({
  plan,
  accountIds,
  periods,
  today,
  timezone,
  decimals,
  includeScheduledItems = false,
}: {
  plan: BudgetPlans;
  accountIds: string[];
  periods: ForecastPeriod[];
  today: string;
  timezone: string;
  decimals: number;
  includeScheduledItems?: boolean;
}): Promise<RecurringTotalsByPeriod> => {
  const totalsByPeriod: RecurringTotalsByPeriod = new Map(
    periods.map(({ period }) => [period.id, emptyRecurringPaymentTotals()]),
  );
  if (!periods.length) return totalsByPeriod;

  const start = periods[0]!.period.startDate;
  const end = periods.at(-1)!.period.endDate;
  const current = periods.find(({ period }) => period.isCurrent);
  const subscriptions = await Subscriptions.findAll({
    attributes: {
      // A rescheduled open period can precede the latest closed one. Only capped schedules need a count.
      include: [
        [
          literal(`(SELECT json_build_object('dueDate', p."dueDate", 'nominalDueDate', p."nominalDueDate")
          ${PERIODS_FOR_SUBSCRIPTION} ORDER BY p."dueDate" DESC LIMIT 1)`),
          'latestPeriod',
        ],
        [
          literal(`CASE WHEN "Subscriptions"."maxOccurrences" IS NOT NULL
          THEN (SELECT COUNT(*) ${PERIODS_FOR_SUBSCRIPTION}) END`),
          'periodCount',
        ],
      ],
    },
    where: {
      ...planSubscriptionsWhere({ plan, accountIds }),
      dueDate: { [Op.ne]: null },
      startDate: { [Op.lt]: addUtcDays({ date: end, days: 2 }) },
      [Op.and]: {
        [Op.or]: [
          { endDate: null },
          { endDate: { [Op.gte]: start } },
          ...(current ? [{ transactionType: TRANSACTION_TYPES.expense }] : []),
        ],
      },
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
      ({ accountId, categoryId }) => accountId !== null || periods.some(({ lineOf }) => lineOf(categoryId) !== null),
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

  const linked = await Subscriptions.findAll({
    attributes: ['id'],
    where: {
      [Op.or]: schedules.flatMap(({ subscription, windows }) =>
        windows.map(({ from, until }) => ({
          id: subscription.id,
          '$transactions.time$': { [Op.gte]: utcInstant({ date: from }), [Op.lt]: utcInstant({ date: until }) },
        })),
      ),
      // A receipt that already settled a period must not cover a second occurrence.
      [Op.and]: literal(`("transactions"."isPlanned" OR NOT EXISTS (
        SELECT 1 ${PERIODS_FOR_SUBSCRIPTION} AND p."transactionId" = "transactions".id
      ))`),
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
          'excludeFromStats',
        ],
      }),
    ],
  });

  const payments = new Map(linked.map(({ id, transactions }) => [id, transactions]));
  // A manually linked receipt can be closer to a previous occurrence than an open one.
  const neighborsWhere = schedules
    .filter(({ subscription }) => payments.get(subscription.id)?.some((tx) => !tx.isPlanned))
    .flatMap(({ subscription, days, windows }) =>
      windows.map(({ from, until }) => ({
        subscriptionId: subscription.id,
        dueDate: { [Op.gte]: addUtcDays({ date: from, days: -days }), [Op.lt]: until },
      })),
    );
  const neighbors = neighborsWhere.length
    ? await SubscriptionPeriods.findAll({
        attributes: ['subscriptionId', 'dueDate'],
        where: { [Op.or]: neighborsWhere },
      })
    : [];
  const neighborsBySubscription = Map.groupBy(neighbors, ({ subscriptionId }) => subscriptionId);

  await Promise.all(
    schedules.map(async ({ subscription, rule, days }) => {
      const { id, periods: open, startDate, endDate, maxOccurrences, transactionType: type } = subscription;
      const latest: Pick<SubscriptionPeriods, 'dueDate' | 'nominalDueDate'> = subscription.getDataValue('latestPeriod');
      const remaining =
        maxOccurrences === null ? Infinity : maxOccurrences - Number(subscription.getDataValue('periodCount'));

      let occurrence = { nominal: periodNominalDate({ period: latest }), dueDate: latest.dueDate };
      const projected: ScheduledDate[] = [];
      const until = addUtcDays({ date: end, days: 2 * days });
      for (let count = 0; count < remaining; count += 1) {
        occurrence = nextScheduledDate({ rule, nominal: occurrence.nominal, after: occurrence.dueDate });
        if (occurrence.dueDate >= until || (endDate && occurrence.dueDate > endDate)) break;
        projected.push(occurrence);
      }
      const coveredDates = new Set<string>();
      const linkedPayments = payments.get(id) ?? [];
      const candidates = [...open, ...(neighborsBySubscription.get(id) ?? []), ...projected];
      for (const tx of linkedPayments) {
        if (tx.isPlanned) continue;
        const nearest = pickNearestOpenPeriod({
          ...rule,
          periods: candidates,
          transactionTime: tx.time,
        });
        if (nearest) coveredDates.add(nearest.dueDate);
      }
      const due = [
        ...open.map((period) => ({ nominal: periodNominalDate({ period }), dueDate: period.dueDate })),
        ...projected.filter((entry) => entry.dueDate >= start),
      ].filter(({ dueDate }) => !coveredDates.has(dueDate));
      const plannedByDate = Map.groupBy(
        linkedPayments.filter(
          (tx) =>
            tx.isPlanned &&
            accountIds.includes(tx.accountId) &&
            tx.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer &&
            !tx.externalData?.balanceAdjustment,
        ),
        (tx) => {
          const day = toZonedDateString({ date: tx.time, timezone });
          if (!tx.excludeFromStats) return day;
          // Excluded from stats, it stands in for its nearest occurrence, as in the Scheduled list.
          const nearest = pickNearestOpenPeriod({ ...rule, periods: due, transactionTime: utcInstant({ date: day }) });
          return nearest?.dueDate ?? day;
        },
      );

      let estimate: number | null | undefined;
      for (const { nominal, dueDate } of due) {
        if (nominal < startDate || (endDate && dueDate > endDate)) continue;
        const period =
          dueDate < start && type === TRANSACTION_TYPES.expense
            ? current
            : periods.find(({ period: candidate }) => candidate.startDate <= dueDate && dueDate < candidate.endDate);
        if (!period) continue;
        const lineId = period.lineOf(subscription.categoryId);
        if (subscription.accountId === null && lineId === null) continue;
        const totals = totalsByPeriod.get(period.period.id)!;
        const item = includeScheduledItems ? { subscriptionId: id, name: subscription.name, date: dueDate } : undefined;
        const planned = plannedByDate.get(dueDate);
        if (planned) {
          for (const tx of planned) {
            const amount = tx.refAmount.toMinorUnits({ decimals });
            if (tx.excludeFromStats) {
              totals.excludedNet += tx.transactionType === TRANSACTION_TYPES.income ? amount : -amount;
              continue;
            }
            addPayment({
              totals,
              type: tx.transactionType,
              amount,
              lineId: period.lineOf(tx.categoryId),
              stillDue: dueDate >= today,
              item: item && { ...item, transactionId: tx.id },
            });
          }
          continue;
        }
        if (estimate === undefined) {
          const amount = await convertSubscriptionAmount({
            userId: plan.userId,
            subscriptionId: id,
            amount: subscription.expectedAmount!,
            currencyCode: subscription.expectedCurrencyCode ?? plan.currencyCode,
            quoteCode: plan.currencyCode,
            date: today,
          });
          estimate = amount?.toMinorUnits({ decimals }) ?? null;
        }
        if (estimate !== null) addPayment({ totals, type, amount: estimate, lineId, stillDue: dueDate >= today, item });
      }
    }),
  );
  return totalsByPeriod;
};
