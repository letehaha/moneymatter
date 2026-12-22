import { TRANSACTION_TYPES } from '@bt/shared/types';
import { dateBound, recordId } from '@common/lib/zod/custom-types';
import { Money } from '@common/types/money';
import { toZonedDateString } from '@common/utils/date';
import { getSpendingsByCategoriesReport } from '@services/stats/reports/spendings-by-categories.report';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';
import { z } from 'zod';

import { defineTool } from '../define-tool';

export const getSpendingByCategoriesTool = defineTool({
  name: 'get_spending_by_categories',
  toolset: 'core',
  access: 'read',
  description:
    'Get spending breakdown by category for a date range. Returns each category with its total amount. Great for understanding where money goes. Defaults to current month expenses.',
  input: {
    startDate: dateBound()
      .optional()
      .describe('First day (YYYY-MM-DD, in your timezone, inclusive). Default: start of current month'),
    endDate: dateBound().optional().describe('Last day (YYYY-MM-DD, in your timezone, inclusive). Default: today'),
    accountId: recordId().optional().describe('Filter by specific account ID'),
    transactionType: z
      .enum([TRANSACTION_TYPES.income, TRANSACTION_TYPES.expense])
      .optional()
      .describe('Transaction type. Default: expense'),
    categoryIds: z.array(recordId()).optional().describe('Only include specific category IDs'),
    excludedCategoryIds: z.array(recordId()).optional().describe('Exclude specific category IDs'),
  },
  run: async ({ userId, args }) => {
    const timezone = await getUserTimezone({ userId });
    const today = toZonedDateString({ date: new Date(), timezone });
    const startDate = args.startDate ?? `${today.slice(0, 8)}01`;
    const endDate = args.endDate ?? today;

    const serialized = await getSpendingsByCategoriesReport({
      userId,
      from: startDate,
      to: endDate,
      accountId: args.accountId,
      transactionType: args.transactionType,
      categoryIds: args.categoryIds,
      excludedCategoryIds: args.excludedCategoryIds,
      timezone,
    });

    // Convert from object keyed by ID to an array for easier AI consumption
    const categories = Object.entries(serialized).map(([id, data]) => ({
      id,
      ...data,
    }));

    const total = categories.reduce((sum, c) => sum.add(Money.fromDecimal(c.amount)), Money.zero()).toNumber();

    return {
      period: { startDate, endDate },
      categories,
      total,
    };
  },
});
