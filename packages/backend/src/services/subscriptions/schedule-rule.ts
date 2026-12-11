import { type ScheduledDate, type ScheduleRule } from '@bt/shared/subscriptions/recurrence';
import type SubscriptionPeriods from '@models/subscription-periods.model';
import type Subscriptions from '@models/subscriptions.model';

export type ScheduleFields = Pick<
  Subscriptions,
  'frequency' | 'intervalUnit' | 'intervalCount' | 'anchorDay' | 'secondAnchorDay' | 'weekendShift'
>;

export const scheduleRuleOf = ({ subscription }: { subscription: ScheduleFields }): ScheduleRule => ({
  frequency: subscription.frequency,
  intervalUnit: subscription.intervalUnit,
  intervalCount: subscription.intervalCount,
  anchorDay: subscription.anchorDay,
  secondAnchorDay: subscription.secondAnchorDay,
  weekendShift: subscription.weekendShift,
});

/** The schedule date a period was moved from, or its own due date when it wasn't moved. */
export const periodNominalDate = ({ period }: { period: Pick<SubscriptionPeriods, 'dueDate' | 'nominalDueDate'> }) =>
  period.nominalDueDate ?? period.dueDate;

/** A period's date columns for an occurrence; `nominalDueDate` is kept only when the move changed the date. */
export const periodDateFields = ({ nominal, dueDate }: ScheduledDate) => ({
  dueDate,
  nominalDueDate: nominal === dueDate ? null : nominal,
});
