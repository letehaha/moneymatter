import { recordId } from '@common/lib/zod/custom-types';
import { getPeriodsQuerySchema } from '@controllers/subscriptions/shared-schemas';
import { getPeriods } from '@services/subscriptions/get-periods';

import { defineTool } from '../define-tool';

export const getRecurringPaymentPeriodsTool = defineTool({
  name: 'get_recurring_payment_periods',
  toolset: 'subscriptions',
  access: 'read',
  description:
    'List a recurring payment’s billing periods, newest due date first, with the status of each (upcoming, overdue, paid, skipped) and the transaction behind a paid one. Returns { periods, total }. Use the period ids with pay_recurring_payment_period, skip_recurring_payment_period, unlink_recurring_payment_period_transaction and revert_recurring_payment_period.',
  input: {
    subscriptionId: recordId().describe('ID of the recurring payment'),
    limit: getPeriodsQuerySchema.shape.limit.describe('Periods per page, 1 to 50. Default 6'),
    offset: getPeriodsQuerySchema.shape.offset.describe('Periods to skip, for the next page. Default 0'),
  },
  run: ({ userId, args }) =>
    getPeriods({
      userId,
      subscriptionId: args.subscriptionId,
      limit: args.limit,
      offset: args.offset,
    }),
});
