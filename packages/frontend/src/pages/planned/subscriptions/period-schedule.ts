import type { SubscriptionDetail } from '@/api/subscriptions';
import {
  LAST_DAY_OF_MONTH,
  type PeriodMoveWindow,
  type ScheduleRule,
  type ScheduledDate,
  nextOpenOccurrence,
  occurrenceOnOrAfter,
  periodMoveWindow,
  resolveRecurrenceStep,
  scheduledDates,
  shiftOffWeekend,
} from '@bt/shared/subscriptions/recurrence';
import {
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_PERIOD_STATUSES,
  SUBSCRIPTION_WEEKEND_SHIFTS,
  type SubscriptionPeriodModel,
} from '@bt/shared/types';
import { format, getDate, getDaysInMonth, getYear, isLastDayOfMonth } from 'date-fns';

import { isIntervalCountValid } from './utils';

const API_DATE_FORMAT = 'yyyy-MM-dd';

type PeriodDates = Pick<SubscriptionPeriodModel, 'id' | 'dueDate' | 'nominalDueDate' | 'status'>;

type ScheduledSubscription = ScheduleRule &
  Pick<SubscriptionDetail, 'endDate' | 'maxOccurrences'> & { periods: PeriodDates[] };

/** Whether a period is settled, so later payments follow from it and it can be reverted. */
export const isConsumed = ({ status }: Pick<PeriodDates, 'status'>) =>
  status === SUBSCRIPTION_PERIOD_STATUSES.paid || status === SUBSCRIPTION_PERIOD_STATUSES.skipped;

const nominalDateOf = ({ nominalDueDate, dueDate }: PeriodDates) => nominalDueDate ?? dueDate;

const latestPeriod = ({ periods }: { periods: PeriodDates[] }) =>
  periods.reduce<PeriodDates | null>(
    (latest, period) => (latest === null || period.dueDate > latest.dueDate ? period : latest),
    null,
  );

/** Where the open `period` may move. `next` is null when it is the last payment of the plan. */
export const getPeriodMoveWindow = ({
  subscription,
  period,
  now,
}: {
  subscription: ScheduledSubscription;
  period: PeriodDates;
  now: Date;
}): Omit<PeriodMoveWindow, 'next'> & { next: string | null } => {
  const { endDate, maxOccurrences, periods } = subscription;
  const window = periodMoveWindow({
    rule: subscription,
    nominal: nominalDateOf(period),
    today: format(now, API_DATE_FORMAT),
    previousDueDate: latestPeriod({ periods: periods.filter(({ id }) => id !== period.id) })?.dueDate,
    endDate,
  });
  const isLast =
    (endDate !== null && window.next > endDate) ||
    (maxOccurrences !== null && periods.filter(isConsumed).length + 1 >= maxOccurrences);
  return { ...window, next: isLast ? null : window.next };
};

/**
 * The date a period was moved from by hand, or null when it wasn't. A paid or skipped period may
 * predate the current weekend setting, so a date either weekend move explains doesn't count.
 */
export const getMovedFrom = ({
  period,
  weekendShift,
}: {
  period: PeriodDates;
  weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS | null;
}): string | null => {
  const nominal = nominalDateOf(period);
  const planned = shiftOffWeekend({ date: nominal, shift: weekendShift });
  if (planned === period.dueDate) return null;
  if (!isConsumed(period)) return planned;

  const weekendDates = Object.values(SUBSCRIPTION_WEEKEND_SHIFTS).map((shift) =>
    shiftOffWeekend({ date: nominal, shift }),
  );
  return period.nominalDueDate === null || weekendDates.includes(period.dueDate) ? null : planned;
};

const isCompleteRule = ({ frequency, intervalUnit, intervalCount }: ScheduleRule) =>
  frequency !== SUBSCRIPTION_FREQUENCIES.custom ||
  Boolean(intervalUnit && isIntervalCountValid({ unit: intervalUnit, count: intervalCount ?? null }));

/**
 * Whether `dueDate` leaves it open if the schedule means this day of month or the last one: it
 * ends a month shorter than 31 days and the schedule steps by months.
 */
export const canPayOnLastDay = ({ rule, dueDate }: { rule: ScheduleRule; dueDate: Date | null }): boolean => {
  if (!dueDate || rule.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly || !isCompleteRule(rule)) return false;
  const { unit } = resolveRecurrenceStep(rule);
  const stepsByMonth = unit === SUBSCRIPTION_INTERVAL_UNITS.month || unit === SUBSCRIPTION_INTERVAL_UNITS.year;
  return stepsByMonth && isLastDayOfMonth(dueDate) && getDaysInMonth(dueDate) < LAST_DAY_OF_MONTH;
};

const PREVIEW_COUNT = 3;
/** A half-typed year such as 0002 would step through centuries of dates. */
const EARLIEST_PREVIEW_YEAR = 2000;

type EditedSubscription = ScheduleRule & Pick<SubscriptionDetail, 'dueDate'> & { periods: PeriodDates[] };

/** The payment left open once `rule` and `dueDate` are saved over the stored schedule. */
const firstOpenOccurrence = ({
  rule,
  dueDate,
  subscription,
}: {
  rule: ScheduleRule;
  dueDate: string;
  subscription: EditedSubscription;
}): ScheduledDate => {
  if (dueDate !== subscription.dueDate) return occurrenceOnOrAfter({ rule, date: dueDate });

  const open = subscription.periods.find((period) => !isConsumed(period));
  const daysChanged =
    rule.anchorDay !== subscription.anchorDay ||
    (rule.secondAnchorDay ?? null) !== (subscription.secondAnchorDay ?? null);
  if (!open || daysChanged) {
    const settled = latestPeriod({ periods: subscription.periods.filter(isConsumed) });
    return nextOpenOccurrence({
      rule,
      dueDate,
      settled: settled && { nominal: nominalDateOf(settled), dueDate: settled.dueDate },
    });
  }
  const nominal = nominalDateOf(open);
  return (rule.weekendShift ?? null) === (subscription.weekendShift ?? null)
    ? { nominal, dueDate: open.dueDate }
    : occurrenceOnOrAfter({ rule, date: nominal });
};

/** The next few payments, from today on, if the edited schedule were saved. */
export const previewScheduleDates = ({
  rule,
  dueDate,
  endDate,
  maxOccurrences,
  subscription,
  now,
}: {
  rule: ScheduleRule;
  dueDate: Date | null;
  endDate: Date | null;
  maxOccurrences: number | null;
  subscription: EditedSubscription;
  now: Date;
}): string[] => {
  if (!dueDate || getYear(dueDate) < EARLIEST_PREVIEW_YEAR || !isCompleteRule(rule)) return [];
  const anchored = { ...rule, anchorDay: rule.anchorDay ?? getDate(dueDate) };
  const first = firstOpenOccurrence({ rule: anchored, dueDate: format(dueDate, API_DATE_FORMAT), subscription });
  const today = format(now, API_DATE_FORMAT);
  const end = endDate && format(endDate, API_DATE_FORMAT);
  let left = maxOccurrences === null ? Infinity : maxOccurrences - subscription.periods.filter(isConsumed).length;

  const dates: string[] = [];
  for (const { dueDate: date } of scheduledDates({
    rule: anchored,
    origin: first.nominal,
    originDueDate: first.dueDate,
  })) {
    if (left <= 0 || dates.length >= PREVIEW_COUNT || (end && date > end)) break;
    if (date >= today) dates.push(date);
    left -= 1;
  }
  return dates;
};
