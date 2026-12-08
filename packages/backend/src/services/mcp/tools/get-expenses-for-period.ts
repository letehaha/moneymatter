import { dateBound, recordId } from '@common/lib/zod/custom-types';
import { toZonedDateString } from '@common/utils/date';
import { getExpensesAmountForPeriodReport } from '@services/stats/reports/expenses-amount-for-period.report';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';
import { z } from 'zod';

import { defineTool } from '../define-tool';

export const getExpensesForPeriodTool = defineTool({
  name: 'get_expenses_for_period',
  toolset: 'core',
  access: 'read',
  description:
    'Get total expense amount for a date range. Returns a single total number. Use this for quick "how much did I spend" queries instead of summing transactions manually.',
  input: {
    startDate: dateBound()
      .optional()
      .describe('First day (YYYY-MM-DD, in your timezone, inclusive). Default: start of current month'),
    endDate: dateBound().optional().describe('Last day (YYYY-MM-DD, in your timezone, inclusive). Default: today'),
    accountId: recordId().optional().describe('Filter by specific account ID'),
    excludedCategoryIds: z.array(recordId()).optional().describe('Exclude specific category IDs from total'),
  },
  run: async ({ userId, args }) => {
    const timezone = await getUserTimezone({ userId });
    const today = toZonedDateString({ date: new Date(), timezone });
    const startDate = args.startDate ?? `${today.slice(0, 8)}01`;
    const endDate = args.endDate ?? today;

    const totalExpenses = await getExpensesAmountForPeriodReport({
      userId,
      from: startDate,
      to: endDate,
      accountId: args.accountId,
      excludedCategoryIds: args.excludedCategoryIds,
      timezone,
    });

    return {
      totalExpenses,
      period: { startDate, endDate },
    };
  },
});
