import type { LoanEventApi } from '@bt/shared/types';
import { format, parseISO } from 'date-fns';

export const ACTIVITY_FILTERS = ['all', 'payments', 'changes', 'notSplit'] as const;
export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number];

type ActivityItem<TPayment> =
  | { kind: 'payment'; key: string; date: Date; payment: TPayment }
  | { kind: 'event'; key: string; date: Date; event: LoanEventApi };

interface ActivityGroup<TPayment> {
  /** yyyy-MM */
  key: string;
  /** First day of the group's month. */
  month: Date;
  items: ActivityItem<TPayment>[];
}

/**
 * Payments newest first, merged with the loan's events and grouped by month. While older payment
 * pages are still to load, events older than the oldest loaded payment wait, so a month never
 * renders without the payments that will later land in it. `notSplit` keeps only the payments in
 * `notSplitIds`, without events.
 */
export const buildActivityGroups = <TPayment extends { id: string; time: Date | string }>({
  payments,
  events,
  filter,
  hasMorePayments,
  notSplitIds,
}: {
  payments: TPayment[];
  events: LoanEventApi[];
  filter: ActivityFilter;
  hasMorePayments: boolean;
  notSplitIds?: ReadonlySet<string>;
}): ActivityGroup<TPayment>[] => {
  const paymentItems: ActivityItem<TPayment>[] =
    filter === 'changes'
      ? []
      : payments
          .filter((payment) => filter !== 'notSplit' || !!notSplitIds?.has(payment.id))
          .map((payment) => ({ kind: 'payment', key: payment.id, date: new Date(payment.time), payment }));

  const oldestLoaded = paymentItems.reduce<Date | null>(
    (oldest, item) => (oldest === null || item.date < oldest ? item.date : oldest),
    null,
  );
  const holdOlderEvents = filter === 'all' && hasMorePayments && oldestLoaded !== null;

  const eventItems: ActivityItem<TPayment>[] =
    filter === 'payments' || filter === 'notSplit'
      ? []
      : events
          .map(
            (event, index): ActivityItem<TPayment> => ({
              kind: 'event',
              key: `event-${index}`,
              date: parseISO(event.at),
              event,
            }),
          )
          .filter((item) => !holdOlderEvents || item.date >= oldestLoaded!);

  const sorted = [...paymentItems, ...eventItems].sort((a, b) => b.date.getTime() - a.date.getTime());

  const groups: ActivityGroup<TPayment>[] = [];
  for (const item of sorted) {
    const key = format(item.date, 'yyyy-MM');
    const last = groups.at(-1);
    if (last?.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, month: new Date(item.date.getFullYear(), item.date.getMonth(), 1), items: [item] });
    }
  }
  return groups;
};
