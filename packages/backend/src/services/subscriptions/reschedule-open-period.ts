import type { ScheduledDate } from '@bt/shared/subscriptions/recurrence';
import { REMIND_BEFORE_DAYS } from '@bt/shared/types';
import { toUtcDateString } from '@common/utils/date';
import SubscriptionPeriodNotifications from '@models/subscription-period-notifications.model';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import { addUtcDays } from '@services/budget-plans/date-ranges';
import { Op } from 'sequelize';

import { resolveOpenPeriodStatus } from './resolve-period-status';
import { periodDateFields } from './schedule-rule';

/**
 * Puts the open period on another date. Reminders whose new day is still ahead will go out
 * again; those whose day has passed count as sent, or the next cron run would send them at once.
 */
export const rescheduleOpenPeriod = async ({
  subscription,
  period,
  occurrence,
  today = toUtcDateString(new Date()),
}: {
  subscription: Subscriptions;
  period: SubscriptionPeriods;
  occurrence: ScheduledDate;
  today?: string;
}) => {
  const { dueDate } = occurrence;
  const dateChanged = dueDate !== period.dueDate;
  await period.update({ ...periodDateFields(occurrence), status: resolveOpenPeriodStatus({ dueDate, today }) });
  if (!dateChanged) return;

  const passed = subscription.remindBefore.filter(
    (preset) => addUtcDays({ date: dueDate, days: -REMIND_BEFORE_DAYS[preset] }) < today,
  );
  await SubscriptionPeriodNotifications.destroy({
    where: { periodId: period.id, remindBeforePreset: { [Op.notIn]: passed } },
  });
  await SubscriptionPeriodNotifications.bulkCreate(
    passed.map((remindBeforePreset) => ({ periodId: period.id, remindBeforePreset, emailSent: true })),
    { ignoreDuplicates: true },
  );
};
