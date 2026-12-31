import { AMOUNT_FILTER_CURRENCY, SORT_DIRECTIONS, TRANSACTION_TYPES } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { DATE_ONLY, zonedDayEnd, zonedDayStart } from '@common/utils/date';
import { toServiceFilters } from '@controllers/transactions.controller/transaction-filters';
import { serializeTransactions } from '@root/serializers/transactions.serializer';
import { getTransactions } from '@services/transactions/get-transactions';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';
import { z } from 'zod';

import { defineTool } from '../define-tool';
import { presentTransactions } from './transaction-output';

const dateInput = () =>
  z
    .string()
    .refine((value) => !DATE_ONLY.test(value) || z.iso.date().safeParse(value).success, 'Invalid calendar date');

export const searchTransactionsTool = defineTool({
  name: 'search_transactions',
  toolset: 'core',
  access: 'read',
  description:
    'Search and filter transactions. Returns transaction amount (original + base currency), category, account, payee (payeeId and payee { id, name }), note, date, type, and tags. Filter by payee with payeeIds (get_payees resolves a name to an id) and by planned state with isPlanned. Use date filters to limit results. Default: last 30 days, 50 items; future plans need a later endDate. Category/tag filters match split parts; matchedAmount is the matching part.',
  input: {
    startDate: dateInput()
      .optional()
      .describe('Start date (ISO 8601). A plain YYYY-MM-DD starts that day in your timezone. Default: 30 days ago'),
    endDate: dateInput()
      .optional()
      .describe(
        'End date (ISO 8601). A plain YYYY-MM-DD includes that whole day in your timezone. Default: now, which hides planned (future-dated) transactions. Set it to a future date to see upcoming plans',
      ),
    accountIds: z.array(recordId()).optional().describe('Filter by account IDs'),
    categoryIds: z.array(recordId()).optional().describe('Filter by category IDs'),
    tagIds: z.array(recordId()).optional().describe('Filter by tag IDs'),
    payeeIds: z
      .array(recordId())
      .optional()
      .describe('Filter by payee (merchant) IDs. Use get_payees to resolve a merchant name to its id'),
    transactionType: z
      .enum([TRANSACTION_TYPES.income, TRANSACTION_TYPES.expense])
      .optional()
      .describe('Filter by transaction type'),
    amountMin: z.number().optional().describe('Minimum amount (decimal, see amountCurrency)'),
    amountMax: z.number().optional().describe('Maximum amount (decimal, see amountCurrency)'),
    amountCurrency: z
      .enum(AMOUNT_FILTER_CURRENCY)
      .optional()
      .describe(
        'Currency of the amount bounds: original (each row in its own currency, default) or base (your base currency)',
      ),
    search: z.string().optional().describe('Search in transaction notes'),
    limit: z.number().optional().describe('Max results (default: 50, max: 500)'),
    offset: z.number().optional().describe('Pagination offset (default: 0)'),
    order: z.enum(['asc', 'desc']).optional().describe('Sort order by date (default: desc)'),
    excludeTransfers: z.boolean().optional().describe('Exclude transfer transactions'),
    excludeRefunds: z.boolean().optional().describe('Exclude refund transactions'),
    linkedAssetId: recordId().optional().describe('Only rows linked to this asset or vehicle account of yours'),
    isPlanned: z
      .boolean()
      .optional()
      .describe(
        'true: only your planned transactions (upcoming, not yet confirmed); false: only real ones. Omit for real ones plus your plans. Plans are dated in the future, so also set endDate beyond them',
      ),
  },
  run: async ({ userId, args }) => {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const limit = Math.min(args.limit ?? 50, 500);

    const timezone = await getUserTimezone({ userId });
    const toBound = ({ value, bound }: { value?: string; bound: typeof zonedDayStart }) =>
      value && DATE_ONLY.test(value) ? bound({ day: value, timezone }).toISOString() : value;

    const startDate = toBound({ value: args.startDate, bound: zonedDayStart }) ?? thirtyDaysAgo.toISOString();
    const endDate = toBound({ value: args.endDate, bound: zonedDayEnd }) ?? now.toISOString();

    const filterParams = {
      ...toServiceFilters({
        amountGte: args.amountMin,
        amountLte: args.amountMax,
        amountCurrency: args.amountCurrency,
      }),
      userId,
      startDate,
      endDate,
      accountIds: args.accountIds,
      categoryIds: args.categoryIds,
      tagIds: args.tagIds,
      payeeIds: args.payeeIds,
      isPlanned: args.isPlanned,
      linkedAssetId: args.linkedAssetId,
      transactionType: args.transactionType as TRANSACTION_TYPES | undefined,
      noteSearch: args.search ? [args.search] : undefined,
      limit,
      from: args.offset ?? 0,
      order: args.order === 'asc' ? SORT_DIRECTIONS.asc : SORT_DIRECTIONS.desc,
      excludeTransfer: args.excludeTransfers,
      excludeRefunds: args.excludeRefunds,
    };

    const transactions = await getTransactions(filterParams);

    const serialized = await presentTransactions({ userId, transactions: serializeTransactions(transactions) });

    return {
      transactions: serialized,
      count: serialized.length,
      limit,
      offset: args.offset ?? 0,
    };
  },
});
