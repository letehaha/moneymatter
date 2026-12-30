import { type ScheduledDate, type ScheduleRule, scheduledDates } from '@bt/shared/subscriptions/recurrence';
import { SUBSCRIPTION_LINK_STATUS, SUBSCRIPTION_PERIOD_STATUSES, SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { moneyToApiDecimalOrNull } from '@common/types/money';
import Categories from '@models/categories.model';
import { connection } from '@models/connection';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import Transactions from '@models/transactions.model';
import { serializeLogoFields } from '@root/serializers/logo-fields.serializer';
import { excludeFromStatsSql } from '@services/stats/stats-transactions';
import { addDays, format, parseISO } from 'date-fns';
import { Includeable, Op, QueryTypes, literal } from 'sequelize';

import { matchToleranceDays, pickNearestOpenPeriod } from './period-match-window';
import { periodNominalDate, scheduleRuleOf, type ScheduleFields } from './schedule-rule';
import { estimateRule, resolveNextExpectedOccurrence } from './subscription-date.utils';

/** What `nextPaymentDate` reads: linked real payments and the earliest open period. */
export const scheduleInclude: Includeable[] = [
  {
    model: Transactions,
    through: {
      attributes: [],
      where: { status: SUBSCRIPTION_LINK_STATUS.active },
    },
    attributes: ['id', 'time'],
    where: { isPlanned: false },
    required: false,
  },
  {
    model: SubscriptionPeriods,
    where: {
      status: { [Op.in]: [SUBSCRIPTION_PERIOD_STATUSES.upcoming, SUBSCRIPTION_PERIOD_STATUSES.overdue] },
    },
    required: false,
    separate: true,
    order: [['dueDate', 'ASC']],
    limit: 1,
  },
];

type ScheduledSubscription = ScheduleFields &
  Pick<Subscriptions, 'startDate' | 'dueDate' | 'isActive' | 'endDate' | 'transactions' | 'periods'>;

/** The earliest open period; an unscheduled subscription derives it from its payments. */
const nextPayment = ({ subscription }: { subscription: ScheduledSubscription }): ScheduledDate | null =>
  resolveNextExpectedOccurrence({
    ...scheduleRuleOf({ subscription }),
    startDate: subscription.startDate,
    transactions: subscription.transactions,
    isActive: subscription.isActive,
    endDate: subscription.endDate,
    dueDate: subscription.dueDate,
    openPeriod: subscription.periods?.[0] ?? null,
  });

/** The schedule's occurrences due in `[from, until)` and not past its end, stepping from `origin`. */
const occurrencesInRange = ({
  rule,
  endDate,
  origin,
  originDueDate,
  from,
  until,
}: {
  rule: ScheduleRule;
  endDate: string | null;
  origin: string | null;
  originDueDate?: string;
  from: string;
  until: string;
}): ScheduledDate[] => {
  const occurrences: ScheduledDate[] = [];
  if (origin === null) return occurrences;

  for (const occurrence of scheduledDates({ rule, origin, originDueDate })) {
    const { dueDate } = occurrence;
    if (dueDate >= until || (endDate && dueDate > endDate)) break;
    if (dueDate >= from) occurrences.push(occurrence);
  }

  return occurrences;
};

/**
 * Every payment date in `[from, until)`: the next one, then the dates the schedule gives
 * after it. The next one is the open period on its own due date, or the payment-based
 * estimate. Needs `scheduleInclude` loaded.
 */
export const paymentOccurrencesInRange = ({
  subscription,
  from,
  until,
}: {
  subscription: ScheduledSubscription;
  from: string;
  until: string;
}): ScheduledDate[] => {
  const next = nextPayment({ subscription });
  return occurrencesInRange({
    rule: estimateRule({
      ...scheduleRuleOf({ subscription }),
      startDate: subscription.startDate,
      transactions: subscription.transactions,
    }),
    endDate: subscription.endDate,
    origin: next?.nominal ?? null,
    originDueDate: next?.dueDate,
    from,
    until,
  });
};

export const paymentDatesInRange = (params: Parameters<typeof paymentOccurrencesInRange>[0]): string[] =>
  paymentOccurrencesInRange(params).map(({ dueDate }) => dueDate);

type ScheduleRangeParams = {
  subscription: ScheduleFields & Pick<Subscriptions, 'startDate' | 'dueDate' | 'endDate'>;
  from: string;
  until: string;
};

const scheduleOccurrencesInRange = ({ subscription, from, until }: ScheduleRangeParams): ScheduledDate[] =>
  occurrencesInRange({
    rule: scheduleRuleOf({ subscription }),
    endDate: subscription.endDate,
    origin: subscription.dueDate ?? subscription.startDate,
    from,
    until,
  });

/** Every date the schedule falls due in `[from, until)`, paid or not, stepping from its first due date. */
export const scheduleDatesInRange = (params: ScheduleRangeParams): string[] =>
  scheduleOccurrencesInRange(params).map(({ dueDate }) => dueDate);

const shiftDay = ({ day, days }: { day: string; days: number }): string =>
  format(addDays(parseISO(day), days), 'yyyy-MM-dd');

/** The weekend move shifts a nominal date by up to two days. */
const WEEKEND_SLACK_DAYS = 2;

/**
 * `scheduleDatesInRange` per subscription id, keeping only the dates stats can count: a skipped
 * period is left out, and so is a date paid by a transaction excluded from stats or covered by a
 * linked one, planned or not, that settled no period. Moved periods sit on the day they are really due.
 * Periods match on the nominal date, so a later weekend-move change can't unskip them.
 * ponytail: exact date match, so a skipped period left off the schedule by a frequency change or
 * a backward reschedule still counts. Match the nearest occurrence if that matters.
 */
export const countedScheduleDates = async ({
  subscriptions,
  from,
  until,
}: {
  subscriptions: Subscriptions[];
  from: string;
  until: string;
}): Promise<Map<string, string[]>> => {
  if (!subscriptions.length) return new Map();
  const ids = subscriptions.map((subscription) => subscription.id);
  const inRange = {
    [Op.gte]: shiftDay({ day: from, days: -WEEKEND_SLACK_DAYS }),
    [Op.lt]: shiftDay({ day: until, days: WEEKEND_SLACK_DAYS }),
  };
  const [periods, excludedLinks]: [SubscriptionPeriods[], { subscriptionId: string; time: string | Date }[]] =
    await Promise.all([
      SubscriptionPeriods.findAll({
        where: {
          subscriptionId: { [Op.in]: ids },
          [Op.or]: [{ dueDate: inRange }, { nominalDueDate: inRange }],
        },
        attributes: [
          'subscriptionId',
          'dueDate',
          'nominalDueDate',
          'status',
          [
            literal(`EXISTS (
            SELECT 1 FROM real_transactions t
            WHERE t.id = "SubscriptionPeriods"."transactionId" AND NOT ${excludeFromStatsSql({ alias: 't' })}
          )`),
            'paidOutsideStats',
          ],
        ],
      }),
      // A payment that settled a period is read through that period above.
      connection.sequelize.query(
        `-- planned-ok: a linked planned payment covers its occurrence too
      SELECT l."subscriptionId", t."time"
      FROM "SubscriptionTransactions" l
      JOIN "Transactions" t ON t.id = l."transactionId" AND t."deletedAt" IS NULL
      WHERE l."subscriptionId" IN (:ids) AND l."status" = :active
        AND NOT ${excludeFromStatsSql({ alias: 't' })}
        AND NOT EXISTS (SELECT 1 FROM "SubscriptionPeriods" p WHERE p."transactionId" = t.id)`,
        { type: QueryTypes.SELECT, replacements: { ids, active: SUBSCRIPTION_LINK_STATUS.active } },
      ),
    ]);
  const periodsById = Map.groupBy(periods, (period) => period.subscriptionId);
  const excludedById = Map.groupBy(excludedLinks, (link) => link.subscriptionId);

  return new Map(
    subscriptions.map((subscription) => {
      const stored = new Map(
        (periodsById.get(subscription.id) ?? []).map((period) => [periodNominalDate({ period }), period]),
      );
      // A moved period can be due in the range while its schedule date sits far outside it.
      const days = [from, until, ...stored.keys()].toSorted();
      const rule = scheduleRuleOf({ subscription });
      // An excluded payment near the edge can be nearer an occurrence outside the range.
      const reach = WEEKEND_SLACK_DAYS + 2 * matchToleranceDays(rule);
      const occurrences = scheduleOccurrencesInRange({
        subscription,
        from: shiftDay({ day: days[0]!, days: -reach }),
        until: shiftDay({ day: days.at(-1)!, days: reach + 1 }),
      }).map(({ nominal, dueDate }) => {
        const period = stored.get(nominal);
        return { period, dueDate: period?.dueDate ?? dueDate };
      });
      const covered = new Set(
        (excludedById.get(subscription.id) ?? []).map(({ time }) =>
          pickNearestOpenPeriod({ ...rule, periods: occurrences, transactionTime: new Date(time) }),
        ),
      );
      const dates = occurrences.flatMap((occurrence) => {
        const { period, dueDate } = occurrence;
        const outsideStats =
          period?.status === SUBSCRIPTION_PERIOD_STATUSES.skipped ||
          period?.getDataValue('paidOutsideStats') ||
          // A period paid by another transaction keeps its date: that payment counts.
          (period?.status !== SUBSCRIPTION_PERIOD_STATUSES.paid && covered.has(occurrence));
        return outsideStats ? [] : [dueDate];
      });
      return [subscription.id, dates.filter((date) => date >= from && date < until)];
    }),
  );
};

interface GetUpcomingPaymentsParams {
  userId: number;
  limit?: number;
  type?: SUBSCRIPTION_TYPES;
}

export const getUpcomingPayments = async ({ userId, limit = 5, type }: GetUpcomingPaymentsParams) => {
  const where: Record<string, unknown> = {
    userId,
    isActive: true,
    expectedAmount: { [Op.ne]: null },
  };
  if (type) where.type = type;

  const subscriptions = await Subscriptions.findAll({
    where,
    include: [{ model: Categories, attributes: ['id', 'name', 'color'] }, ...scheduleInclude],
  });

  return subscriptions
    .map((sub) => {
      const plain = sub.toJSON();

      return {
        subscriptionId: plain.id,
        subscriptionName: plain.name,
        ...serializeLogoFields({ entity: plain }),
        expectedAmount: moneyToApiDecimalOrNull(plain.expectedAmount),
        expectedCurrencyCode: plain.expectedCurrencyCode,
        transactionType: plain.transactionType,
        nextPaymentDate: nextPayment({ subscription: plain })?.dueDate ?? null,
        frequency: plain.frequency,
        intervalUnit: plain.intervalUnit,
        intervalCount: plain.intervalCount,
        categoryName: plain.category?.name ?? null,
        categoryColor: plain.category?.color ?? null,
      };
    })
    .toSorted((a, b) => {
      if (!a.nextPaymentDate) return 1;
      if (!b.nextPaymentDate) return -1;
      return a.nextPaymentDate.localeCompare(b.nextPaymentDate);
    })
    .slice(0, limit);
};
