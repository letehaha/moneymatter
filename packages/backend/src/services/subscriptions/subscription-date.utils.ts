import {
  type ScheduledDate,
  type ScheduleRule,
  nextScheduledDate,
  occurrenceOnOrAfter,
} from '@bt/shared/subscriptions/recurrence';
import { SUBSCRIPTION_FREQUENCIES } from '@bt/shared/types';
import type SubscriptionPeriods from '@models/subscription-periods.model';

import { periodNominalDate } from './schedule-rule';

type EstimateParams = ScheduleRule & {
  startDate: string;
  transactions?: Array<{ time?: Date | string }>;
};

const latestPaymentDay = ({ transactions }: Pick<EstimateParams, 'transactions'>): string | null =>
  (transactions ?? [])
    .flatMap((tx) => (tx.time ? [toUtcDay({ date: new Date(tx.time) })] : []))
    .toSorted()
    .at(-1) ?? null;

/**
 * The rule an estimate steps by. A step schedule with no stored day returns to the day of its latest
 * payment, or of its start date when nothing is paid, so every later date keeps the day the estimate
 * steps from.
 * ponytail: a 30th payer whose latest payment fell on Feb 28 steps on the 28th until the next payment.
 */
export const estimateRule = ({ startDate, transactions, ...rule }: EstimateParams): ScheduleRule => {
  if (rule.anchorDay != null || rule.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly) return rule;
  const from = latestPaymentDay({ transactions }) ?? startDate;
  return { ...rule, anchorDay: Number(from.slice(8, 10)) };
};

/**
 * Payment-based estimate of the next occurrence: the first one due after both the latest
 * payment day and today, moved off a weekend when the schedule asks.
 * ponytail: a step schedule steps from the payment day itself, so a payment made on a moved
 * date can pull the estimate a day or two early. Fine for an estimate.
 */
export const computeNextExpectedOccurrence = (params: EstimateParams): ScheduledDate => {
  const rule = estimateRule(params);
  const startDay = params.startDate.slice(0, 10);
  const today = toUtcDay({ date: new Date() });
  const paidDay = latestPaymentDay(params);

  // A start date that hasn't arrived yet is itself the next payment, so nothing is advanced.
  if (!paidDay && startDay >= today) return occurrenceOnOrAfter({ rule, date: startDay });

  const from = paidDay ?? startDay;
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
