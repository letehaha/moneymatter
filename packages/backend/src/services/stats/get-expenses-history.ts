import { TRANSACTION_TYPES } from '@bt/shared/types';
import * as Transactions from '@models/transactions.model';
import { type StatsScopeFilters, buildStatsScopeWhere, legCategoryWhere } from '@services/stats/stats-scope-filters';
import { statsTransactions } from '@services/stats/stats-transactions';
import { Op } from 'sequelize';

type GetExpensesHistoryResponseSchema = Pick<
  Transactions.default,
  | 'id'
  | 'accountId'
  | 'time'
  | 'amount'
  | 'refAmount'
  | 'currencyCode'
  | 'categoryId'
  | 'refundLinked'
  | 'transactionType'
  | 'isPlanned'
>;

interface GetExpensesHistoryParams extends StatsScopeFilters {
  userId: number;
  from?: string;
  to?: string;
  /** Transaction types to include in the query. Defaults to `[TRANSACTION_TYPES.expense]`. */
  transactionTypes?: readonly [TRANSACTION_TYPES, ...TRANSACTION_TYPES[]];
  /** Pre-expanded descendant category ids; narrows rows in SQL to those matching on primary or split category. */
  expandedCategoryIds?: string[];
  /** Drops pending planned rows, leaving only money that actually moved. */
  excludePlanned?: boolean;
  /** IANA zone whose calendar days `from` and `to` name. Defaults to UTC. */
  timezone?: string;
  /** Decimals of the base currency: the scale a loan payment's non-principal part is rounded at. */
  decimals: number;
}

/**
 * Fetches transaction history for spending-by-categories reports within an optional date range and scope.
 *
 * Optional `expandedCategoryIds` filters rows in SQL via `legCategoryWhere` (primary or any split);
 * hidden categories and per-leg category/tag filtering remain on the caller so splits mixing
 * included and excluded categories keep only their matching legs.
 */
export const getExpensesHistory = async ({
  userId,
  from,
  to,
  accountId,
  accountIds,
  payeeIds,
  excludedPayeeIds,
  tagIds,
  excludedTagIds,
  expandedCategoryIds,
  transactionTypes = [TRANSACTION_TYPES.expense],
  excludePlanned,
  timezone = 'UTC',
  decimals,
}: GetExpensesHistoryParams): Promise<GetExpensesHistoryResponseSchema[]> => {
  const dataAttributes: (keyof Transactions.default)[] = [
    'id',
    'accountId',
    'time',
    'amount',
    'refAmount',
    'currencyCode',
    'categoryId',
    'refundLinked',
    'transactionType',
    'isPlanned',
  ];

  const typeCondition =
    transactionTypes.length === 1
      ? { transactionType: transactionTypes[0] }
      : { transactionType: { [Op.in]: [...transactionTypes] } };

  // Refunds are left gross here: the caller runs them through the category-allocation engine,
  // which resolves the pairs itself.
  const { rows } = await statsTransactions({
    access: { accessibleTo: userId },
    // See the note in `get-cash-flow.ts`: a widened row scope makes `'include'` leak
    // other members' plans into this caller's numbers.
    planned: excludePlanned ? 'exclude' : { visibleTo: userId },
    refunds: 'ignore',
    loanPrincipal: 'per-payment',
    decimals,
    window: { from, to, timezone },
    where: {
      [Op.and]: [
        typeCondition,
        ...(expandedCategoryIds?.length ? [legCategoryWhere({ categoryIds: expandedCategoryIds })] : []),
        ...buildStatsScopeWhere({ accountId, accountIds, payeeIds, excludedPayeeIds, tagIds, excludedTagIds }),
      ],
    },
    attributes: dataAttributes,
  });

  return rows;
};
