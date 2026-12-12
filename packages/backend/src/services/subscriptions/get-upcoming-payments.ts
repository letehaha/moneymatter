import { type ScheduledDate, type ScheduleRule, scheduledDates } from '@bt/shared/subscriptions/recurrence';
import { SUBSCRIPTION_LINK_STATUS, SUBSCRIPTION_PERIOD_STATUSES, SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { moneyToApiDecimalOrNull } from '@common/types/money';
import Categories from '@models/categories.model';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import { transactionsInclude } from '@models/transactions-query';
import { serializeLogoFields } from '@root/serializers/logo-fields.serializer';
import { addDays, format, parseISO } from 'date-fns';
import { Includeable, Op } from 'sequelize';

import { periodNominalDate, scheduleRuleOf, type ScheduleFields } from './schedule-rule';
import { resolveNextExpectedOccurrence } from './subscription-date.utils';

export const linkedRealPaymentsInclude = transactionsInclude({
  planned: 'exclude',
  through: {
    attributes: [],
    where: { status: SUBSCRIPTION_LINK_STATUS.active },
  },
  attributes: ['id', 'time'],
  required: false,
});

/** What `nextPaymentDate` reads: linked real payments and the earliest open period. */
export const scheduleInclude: Includeable[] = [
  linkedRealPaymentsInclude,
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
export const paymentDatesInRange = ({
  subscription,
  from,
  until,
}: {
  subscription: ScheduledSubscription;
  from: string;
  until: string;
}): string[] => {
  const next = nextPayment({ subscription });
  return occurrencesInRange({
    rule: {
      ...scheduleRuleOf({ subscription }),
      anchorDay: subscription.anchorDay ?? Number(subscription.startDate.slice(8, 10)),
    },
    endDate: subscription.endDate,
    origin: next?.nominal ?? null,
    originDueDate: next?.dueDate,
    from,
    until,
  }).map(({ dueDate }) => dueDate);
};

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
 * `scheduleDatesInRange` per subscription id, with its skipped periods left out and its moved
 * periods on the day they are really due. Periods match on the nominal date, so a later
 * weekend-move change can't unskip them.
 * ponytail: exact date match, so a skipped period left off the schedule by a frequency change or
 * a backward reschedule still counts. Match the nearest occurrence if that matters.
 */
export const unskippedScheduleDates = async ({
  subscriptions,
  from,
  until,
}: {
  subscriptions: Subscriptions[];
  from: string;
  until: string;
}): Promise<Map<string, string[]>> => {
  const inRange = {
    [Op.gte]: shiftDay({ day: from, days: -WEEKEND_SLACK_DAYS }),
    [Op.lt]: shiftDay({ day: until, days: WEEKEND_SLACK_DAYS }),
  };
  const periods = subscriptions.length
    ? await SubscriptionPeriods.findAll({
        where: {
          subscriptionId: { [Op.in]: subscriptions.map((subscription) => subscription.id) },
          [Op.or]: [{ dueDate: inRange }, { nominalDueDate: inRange }],
        },
        attributes: ['subscriptionId', 'dueDate', 'nominalDueDate', 'status'],
      })
    : [];
  const periodsById = Map.groupBy(periods, (period) => period.subscriptionId);

  return new Map(
    subscriptions.map((subscription) => {
      const stored = new Map(
        (periodsById.get(subscription.id) ?? []).map((period) => [periodNominalDate({ period }), period]),
      );
      // A moved period can be due in the range while its schedule date sits far outside it.
      const days = [from, until, ...stored.keys()].toSorted();
      const dates = scheduleOccurrencesInRange({
        subscription,
        from: shiftDay({ day: days[0]!, days: -WEEKEND_SLACK_DAYS }),
        until: shiftDay({ day: days.at(-1)!, days: WEEKEND_SLACK_DAYS + 1 }),
      }).flatMap(({ nominal, dueDate }) => {
        const period = stored.get(nominal);
        if (period?.status === SUBSCRIPTION_PERIOD_STATUSES.skipped) return [];
        return [period?.dueDate ?? dueDate];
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
