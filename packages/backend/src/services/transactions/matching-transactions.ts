import {
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type TransactionsSummaryResponse,
  dedupeTransferLegs,
  sumTransactionTotals,
} from '@bt/shared/types';
import { getReportBaseCurrencyDecimals } from '@common/lib/currency-precision';
import { Money, minorUnitsToApiDecimal } from '@common/types/money';
import { ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';

import { getTransactions } from './get-transactions';
import { getMatchedShares } from './matched-legs';

type ListFilters = Omit<
  Parameters<typeof getTransactions>[0],
  'from' | 'limit' | 'order' | 'sortBy' | 'attributes' | 'isRaw' | 'statsOnly'
>;

/** `amount` and `refAmount` are the exact DECIMAL strings the raw read returns. */
interface MatchingRow {
  id: string;
  userId: number;
  accountId: RecordId;
  transactionType: TRANSACTION_TYPES;
  transferNature: TRANSACTION_TRANSFER_NATURE;
  transferId: string | null;
  categoryId: RecordId | null;
  amount: string;
  refAmount: string;
}

/** Every transaction the list shows for these filters, with the list's visibility scope. */
const findMatchingRows = async (filters: ListFilters): Promise<MatchingRow[]> => {
  // ponytail: loads every matching row and aggregates in JS. Move to a SQL aggregate
  // if summaries get slow on very large ledgers.
  // The raw read makes `amount` and `refAmount` the DECIMAL columns' exact strings.
  return (await getTransactions({
    ...filters,
    isRaw: true,
    limit: Infinity,
    attributes: [
      'id',
      'userId',
      'accountId',
      'transactionType',
      'transferNature',
      'transferId',
      'categoryId',
      'amount',
      'refAmount',
    ],
  })) as unknown as MatchingRow[];
};

export const getTransactionsSummary = async (filters: ListFilters): Promise<TransactionsSummaryResponse> => {
  const decimals = await getReportBaseCurrencyDecimals({ userId: filters.userId });
  const rows = dedupeTransferLegs(await findMatchingRows(filters)).map((row) => ({
    ...row,
    amount: Money.fromDecimal(row.amount),
    refAmount: Money.fromDecimal(row.refAmount),
  }));
  // Under a category or tag filter a split row counts only its matching legs.
  const shares = await getMatchedShares({ rows, filters, decimals });
  // Summed in the base currency's minor units, so the totals are exact integers.
  const totals = sumTransactionTotals(
    rows.map((row) => ({
      ...row,
      refAmount: shares.get(row.id)?.refMinor ?? row.refAmount.toMinorUnits({ decimals }),
    })),
  );

  return {
    count: rows.length,
    income: minorUnitsToApiDecimal({ value: totals.income, decimals }),
    expense: minorUnitsToApiDecimal({ value: totals.expense, decimals }),
    net: minorUnitsToApiDecimal({ value: totals.net, decimals }),
    transfers: minorUnitsToApiDecimal({ value: totals.transfers, decimals }),
  };
};

/**
 * Ids a bulk action acts on. A filter selection resolves to the rows the caller created
 * on accounts they own: the same rows the UI lets them tick, so rows on accounts shared
 * with them stay out even when they were never loaded client-side.
 */
export const resolveBulkTargetIds = async ({
  userId,
  transactionIds,
  selection,
}: {
  userId: number;
  transactionIds?: string[];
  selection?: { filters: Omit<ListFilters, 'userId'>; excludedIds: string[] };
}): Promise<string[]> => {
  if (transactionIds) return transactionIds;
  if (!selection) throw new ValidationError({ message: 'Provide either transactionIds or selection' });

  const [rows, ownedAccounts] = await Promise.all([
    findMatchingRows({ ...selection.filters, userId }),
    Accounts.findAll({ where: { userId }, attributes: ['id'], raw: true }),
  ]);
  const ownedAccountIds = new Set(ownedAccounts.map((account) => account.id));

  // Unticking either leg of a transfer keeps the whole transfer out: the client may show
  // the income leg while the expense leg, the one kept by the dedup, is still unloaded.
  const excludedIds = new Set(selection.excludedIds);
  const excludedTransferIds = new Set(
    rows.filter((row) => excludedIds.has(row.id) && row.transferId).map((row) => row.transferId),
  );

  return dedupeTransferLegs(
    rows.filter(
      (row) =>
        row.userId === userId &&
        ownedAccountIds.has(row.accountId) &&
        !excludedIds.has(row.id) &&
        !excludedTransferIds.has(row.transferId),
    ),
  ).map((row) => row.id);
};
