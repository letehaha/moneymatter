import {
  type ScheduledDate,
  type ScheduleRule,
  nextScheduledDate,
  occurrenceOnOrAfter,
} from '@bt/shared/subscriptions/recurrence';
import type SubscriptionPeriods from '@models/subscription-periods.model';

import { periodNominalDate } from './schedule-rule';

type EstimateParams = ScheduleRule & {
  startDate: string;
  transactions?: Array<{ time?: Date | string }>;
};

/**
 * Payment-based estimate of the next occurrence: the first one due after both the latest
 * payment day and today, moved off a weekend when the schedule asks.
 * ponytail: a step schedule steps from the payment day itself, so a payment made on a moved
 * date can pull the estimate a day or two early. Fine for an estimate.
 */
export const computeNextExpectedOccurrence = ({ startDate, transactions, ...rule }: EstimateParams): ScheduledDate => {
  const startDay = startDate.slice(0, 10);
  const today = toUtcDay({ date: new Date() });

  const txDays = (transactions ?? []).flatMap((tx) => (tx.time ? [toUtcDay({ date: new Date(tx.time) })] : []));

  // A start date that hasn't arrived yet is itself the next payment, so nothing is advanced.
  if (txDays.length === 0 && startDay >= today) return occurrenceOnOrAfter({ rule, date: startDay });

  const from = txDays.length > 0 ? txDays.reduce((latest, day) => (day > latest ? day : latest)) : startDay;
  return nextScheduledDate({ rule, nominal: from, after: from > today ? from : today });
};

export const computeNextExpectedDate = (params: EstimateParams): string =>
  computeNextExpectedOccurrence(params).dueDate;

type ResolveNextExpectedParams = EstimateParams & {
  isActive: boolean;
  /** Inclusive last day: a next date after it means the subscription is over. */
  endDate: string | null;
  dueDate: string | null;
};

/**
 * A scheduled subscription (`dueDate` set) is due on its open period and has no next date
 * once the schedule is consumed; an unscheduled one is estimated from its payments.
 */
export const resolveNextExpectedOccurrence = ({
  isActive,
  endDate,
  dueDate,
  openPeriod,
  ...estimate
}: ResolveNextExpectedParams & {
  /** The earliest unpaid, unskipped period, when one exists. */
  openPeriod?: Pick<SubscriptionPeriods, 'dueDate' | 'nominalDueDate'> | null;
}): ScheduledDate | null => {
  if (!isActive) return null;

  let next: ScheduledDate | null = null;
  if (openPeriod) {
    next = { nominal: periodNominalDate({ period: openPeriod }), dueDate: openPeriod.dueDate };
  } else if (!dueDate) {
    next = computeNextExpectedOccurrence(estimate);
  }

  if (next && endDate && next.dueDate > endDate.slice(0, 10)) return null;

  return next;
};

export const resolveNextExpectedDate = ({
  openPeriodDueDate,
  ...params
}: ResolveNextExpectedParams & {
  /** Due date of the earliest unpaid, unskipped period, when one exists. */
  openPeriodDueDate?: string | null;
}): string | null =>
  resolveNextExpectedOccurrence({
    ...params,
    openPeriod: openPeriodDueDate ? { dueDate: openPeriodDueDate, nominalDueDate: null } : null,
  })?.dueDate ?? null;

const toUtcDay = ({ date }: { date: Date }): string => date.toISOString().split('T')[0]!;
