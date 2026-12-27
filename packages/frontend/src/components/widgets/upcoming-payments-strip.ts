import type { SubscriptionListItem } from '@/api/subscriptions';
import {
  type SubscriptionDueStatus,
  getSubscriptionDueStatus,
  isDueSoon,
} from '@/pages/planned/subscriptions/subscription-due-status';
import { scheduledDates } from '@bt/shared/subscriptions/recurrence';
import { type LoanOccurrence, TRANSACTION_TYPES } from '@bt/shared/types';
import { addDays, differenceInCalendarDays, isValid, parseISO, startOfDay } from 'date-fns';

const STRIP_DAYS = 30;

/**
 * `next` (the open period or the estimate), then the schedule's later due dates. The
 * schedule runs from the open period's unmoved date, as the backend steps it, so
 * month-end days, weekend moves and moves by hand match. `YYYY-MM-DD` strings are calendar days.
 */
function* occurrencesFrom({ sub, next }: { sub: SubscriptionListItem; next: string }): Generator<string> {
  yield next;
  const origin = sub.currentPeriod?.nominalDueDate ?? sub.currentPeriod?.dueDate ?? sub.dueDate ?? next;
  for (const { dueDate } of scheduledDates({ rule: sub, origin, originDueDate: sub.currentPeriod?.dueDate })) {
    if (dueDate > next) yield dueDate;
  }
}

export interface StripDay {
  date: Date;
  outflow: number;
  inflow: number;
  status: SubscriptionDueStatus;
}

/**
 * Buckets every occurrence in the next STRIP_DAYS days by day, in base currency.
 * A subscription recurs on its frequency, so a weekly one lands on up to 5 days.
 * An overdue payment is still owed, so it is counted on today.
 *
 * ponytail: ignores `maxOccurrences`, so an installment ending inside the window is drawn past its last payment.
 */
export const buildPaymentsStrip = ({
  subscriptions,
  loanPayments = [],
  now,
  toBase,
}: {
  subscriptions: SubscriptionListItem[];
  loanPayments?: LoanOccurrence[];
  now: Date;
  toBase: (params: { amount: number; currencyCode: string | null }) => number | null;
}): { days: StripDay[]; totalOutflow: number } => {
  const today = startOfDay(now);
  const days: StripDay[] = Array.from({ length: STRIP_DAYS }, (_, index) => ({
    date: addDays(today, index),
    outflow: 0,
    inflow: 0,
    status: null,
  }));

  for (const sub of subscriptions) {
    if (!sub.nextDueDate || sub.expectedAmount == null) continue;
    const amount = toBase({ amount: Math.abs(sub.expectedAmount), currencyCode: sub.expectedCurrencyCode });
    if (amount === null || !isValid(parseISO(sub.nextDueDate))) continue;
    const end = sub.endDate ? parseISO(sub.endDate) : null;

    let n = 0;
    for (const occurrence of occurrencesFrom({ sub, next: sub.nextDueDate })) {
      const isFirst = n++ === 0;
      const date = parseISO(occurrence);
      const offset = differenceInCalendarDays(date, today);
      if (offset >= STRIP_DAYS || (!isFirst && end && date > end)) break;
      if (offset < 0 && !isFirst) continue;

      const day = days[Math.max(0, offset)]!;
      if (sub.transactionType === TRANSACTION_TYPES.income) day.inflow += amount;
      else day.outflow += amount;

      // Only the first occurrence carries a due status; later ones are drawn as plain amounts.
      const status = isFirst ? getSubscriptionDueStatus({ subscription: sub, now }) : null;
      if (status === 'overdue' || (status === 'dueSoon' && day.status === null)) day.status = status;
    }
  }

  for (const { date, refAmount } of loanPayments) {
    const day = days[differenceInCalendarDays(parseISO(date), today)];
    if (!day) continue;
    day.outflow += refAmount;
    if (day.status === null && isDueSoon({ dueDate: date, now })) day.status = 'dueSoon';
  }

  return { days, totalOutflow: days.reduce((sum, day) => sum + day.outflow, 0) };
};
