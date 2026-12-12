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
  from,
  until,
}: {
  rule: ScheduleRule;
  endDate: string | null;
  origin: string | null;
  from: string;
  until: string;
}): ScheduledDate[] => {
  const occurrences: ScheduledDate[] = [];
  if (origin === null) return occurrences;

  for (const occurrence of scheduledDates({ rule, origin })) {
    const { dueDate } = occurrence;
    if (dueDate >= until || (endDate && dueDate > endDate)) break;
    if (dueDate >= from) occurrences.push(occurrence);
  }

  return occurrences;
};

/**
 * Every payment date in `[from, until)`, stepping from the next one: the open period's
 * schedule date, or the payment-based estimate. Needs `scheduleInclude` loaded.
 */
export const paymentDatesInRange = ({
  subscription,
  from,
  until,
}: {
  subscription: ScheduledSubscription;
  from: string;
  until: string;
}): string[] =>
  occurrencesInRange({
    rule: {
      ...scheduleRuleOf({ subscription }),
      anchorDay: subscription.anchorDay ?? Number(subscription.startDate.slice(8, 10)),
    },
    endDate: subscription.endDate,
    origin: nextPayment({ subscription })?.nominal ?? null,
    from,
    until,
  }).map(({ dueDate }) => dueDate);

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

/** A skipped period's stored date sits up to two days off its nominal date, which sits up to two days off the range. */
const SKIPPED_LOOKUP_SLACK_DAYS = 4;

/**
 * `scheduleDatesInRange` per subscription id, without the occurrences of its skipped periods,
 * matched on the nominal date so a later weekend-move change can't unskip them.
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
  const periods = subscriptions.length
    ? await SubscriptionPeriods.findAll({
        where: {
          subscriptionId: { [Op.in]: subscriptions.map((subscription) => subscription.id) },
          status: SUBSCRIPTION_PERIOD_STATUSES.skipped,
          dueDate: {
            [Op.gte]: shiftDay({ day: from, days: -SKIPPED_LOOKUP_SLACK_DAYS }),
            [Op.lt]: shiftDay({ day: until, days: SKIPPED_LOOKUP_SLACK_DAYS }),
          },
        },
        attributes: ['subscriptionId', 'dueDate', 'nominalDueDate'],
      })
    : [];
  const skipped = new Set(periods.map((period) => `${period.subscriptionId}|${periodNominalDate({ period })}`));
  return new Map(
    subscriptions.map((subscription) => [
      subscription.id,
      scheduleOccurrencesInRange({ subscription, from, until })
        .filter(({ nominal }) => !skipped.has(`${subscription.id}|${nominal}`))
        .map(({ dueDate }) => dueDate),
    ]),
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
