import { isPeriodMoveAllowed, periodMoveWindow } from '@bt/shared/subscriptions/recurrence';
import { toZonedDateString } from '@common/utils/date';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ConflictError, ValidationError } from '@js/errors';
import SubscriptionPeriods from '@models/subscription-periods.model';
import { withTransaction } from '@services/common/with-transaction';
import { Op } from 'sequelize';

import { OPEN_STATUSES } from './ensure-next-period';
import { findSubscriptionOrThrow } from './helpers';
import { rescheduleOpenPeriod } from './reschedule-open-period';
import { periodNominalDate, scheduleRuleOf } from './schedule-rule';

interface MovePeriodParams {
  userId: number;
  subscriptionId: string;
  periodId: string;
  /** `YYYY-MM-DD` */
  dueDate: string;
  /** The zone whose calendar day counts as today. */
  timezone: string;
}

/**
 * Moves one open payment to another day. Its schedule date is kept, so later payments stay
 * where they are.
 */
export const movePeriod = withTransaction(
  async ({ userId, subscriptionId, periodId, dueDate, timezone }: MovePeriodParams) => {
    const subscription = await findSubscriptionOrThrow({ id: subscriptionId, userId });

    const period = await findOrThrowNotFound({
      query: SubscriptionPeriods.findOne({ where: { id: periodId, subscriptionId }, lock: true }),
      message: t({ key: 'subscriptions.periodNotFound' }),
    });

    if (!OPEN_STATUSES.some((status) => status === period.status)) {
      throw new ConflictError({ message: t({ key: 'subscriptions.validation.movePeriod.notOpen' }) });
    }

    const previous = await SubscriptionPeriods.findOne({
      where: { subscriptionId, id: { [Op.ne]: periodId } },
      order: [['dueDate', 'DESC']],
      attributes: ['dueDate'],
    });
    const today = toZonedDateString({ date: new Date(), timezone });
    const nominal = periodNominalDate({ period });
    const window = periodMoveWindow({
      rule: scheduleRuleOf({ subscription }),
      nominal,
      today,
      previousDueDate: previous?.dueDate,
      endDate: subscription.endDate,
    });

    if (!isPeriodMoveAllowed({ window, date: dueDate })) {
      throw new ValidationError({ message: t({ key: 'subscriptions.validation.movePeriod.outOfRange' }) });
    }

    if (dueDate === period.dueDate) return period;

    await rescheduleOpenPeriod({ subscription, period, occurrence: { nominal, dueDate }, today });

    return period.reload();
  },
);
