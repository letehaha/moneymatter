import type { DuplicateMatch, ParsedTransactionRow } from '@bt/shared/types';
import { TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { zonedDayEnd, zonedDayStart } from '@common/utils/date';
import { findTransactions } from '@models/transactions-query';
import * as Transactions from '@models/transactions.model';
import { decimalsOfAccount, getAccountDecimals } from '@services/import-export/core/duplicates/get-account-decimals';
import { importDayKey } from '@services/import-export/core/duplicates/import-day-key';
import { duplicateAmountKey } from '@services/transactions/duplicates-detection/amount-key';
import { Op } from 'sequelize';

import { readOfxUpload } from './upload-cache';

// Trashed and reconciliation-removed rows still hold their (accountId, originalId) unique slot.
export const findTransactionsByOriginalIds = ({ userId, originalIds }: { userId: number; originalIds: string[] }) =>
  findTransactions({
    where: { originalId: { [Op.in]: originalIds } },
    paranoid: false,
    planned: 'include',
    access: { creator: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
  });

export async function detectOfxDuplicates({
  userId,
  uploadId,
  accountMapping,
  timezone = 'UTC',
}: {
  userId: number;
  uploadId: string;
  accountMapping: import('@bt/shared/types').OfxAccountMapping;
  timezone?: string;
}): Promise<{ duplicates: DuplicateMatch[] }> {
  const parsed = await readOfxUpload({ userId, uploadId });
  const accountNameToId = new Map<string, string | null>();

  for (const account of parsed.accounts) {
    const mapping = accountMapping[account.sourceAccountKey];
    if (mapping?.action === 'link-existing') {
      accountNameToId.set(account.sourceAccountKey, mapping.accountId);
    }
  }

  if (accountNameToId.size === 0) return { duplicates: [] };

  const currencyByAccountKey = new Map(parsed.accounts.map((account) => [account.sourceAccountKey, account.currency]));
  const validRows: ParsedTransactionRow[] = parsed.transactions
    .filter((tx) => accountNameToId.has(tx.sourceAccountKey))
    .map((tx) => ({
      rowIndex: tx.rowIndex,
      originalId: tx.sourceTransactionKey,
      date: tx.date,
      amount: Money.fromDecimal(tx.amount).abs().toNumber(),
      description: tx.note,
      accountName: tx.sourceAccountKey,
      currencyCode: currencyByAccountKey.get(tx.sourceAccountKey)!,
      transactionType: tx.type === TRANSACTION_TYPES.expense ? 'expense' : 'income',
    }));

  const duplicates = await findOfxDuplicates({ userId, validRows, accountNameToId, timezone });
  return { duplicates };
}

async function findOfxDuplicates({
  userId,
  validRows,
  accountNameToId,
  timezone,
}: {
  userId: number;
  validRows: ParsedTransactionRow[];
  accountNameToId: Map<string, string | null>;
  timezone: string;
}): Promise<DuplicateMatch[]> {
  const duplicates: DuplicateMatch[] = [];
  const rowsByOriginalId = new Map<string, ParsedTransactionRow>();
  const fallbackRows: ParsedTransactionRow[] = [];

  for (const row of validRows) {
    const accountId = accountNameToId.get(row.accountName);
    if (!accountId) continue;
    // A FITID is authoritative. If it does not match, do not let the less
    // precise fallback rules classify the row as a duplicate.
    if (row.originalId) rowsByOriginalId.set(`${accountId}:${row.originalId}`, row);
    else fallbackRows.push(row);
  }

  if (rowsByOriginalId.size > 0) {
    const originalIds = [...new Set([...rowsByOriginalId.values()].map((row) => row.originalId!))];
    const matches = await findTransactionsByOriginalIds({ userId, originalIds });

    for (const transaction of matches) {
      if (!transaction.originalId) continue;
      const row = rowsByOriginalId.get(`${transaction.accountId}:${transaction.originalId}`);
      if (row) duplicates.push(toDuplicateMatch({ row, transaction, matchType: 'originalId', timezone }));
    }
  }

  if (fallbackRows.length === 0) return duplicates;

  const dates = fallbackRows.map(({ date }) => date);
  const minDay = importDayKey({ iso: dates.reduce((left, right) => (left < right ? left : right)), timezone });
  const maxDay = importDayKey({ iso: dates.reduce((left, right) => (left > right ? left : right)), timezone });
  const accountIds = [...new Set(fallbackRows.map((row) => accountNameToId.get(row.accountName)!))];
  const decimalsByAccountId = await getAccountDecimals({ accountIds });
  const existing = await Transactions.findWithFilters({
    access: { creator: userId },
    accountIds,
    startDate: zonedDayStart({ day: minDay, timezone }).toISOString(),
    endDate: zonedDayEnd({ day: maxDay, timezone }).toISOString(),
    completeness: { cap: { limit: 10000, onTruncated: 'log' } },
    planned: 'exclude',
    balanceAdjustments: 'include',
  });

  // Keep only the first transaction for each exact fallback identity. This
  // makes lookup O(1) per imported row and avoids fuzzy description work.
  const firstByFallbackKey = new Map<string, Transactions.default>();
  for (const transaction of existing) {
    const key = fallbackKey({
      accountId: transaction.accountId,
      date: new Date(transaction.time).toISOString(),
      amount: transaction.amount,
      decimals: decimalsOfAccount({ decimalsByAccountId, accountId: transaction.accountId }),
      transactionType: transaction.transactionType,
      timezone,
    });
    if (!firstByFallbackKey.has(key)) firstByFallbackKey.set(key, transaction);
  }

  for (const row of fallbackRows) {
    const accountId = accountNameToId.get(row.accountName)!;
    const decimals = decimalsByAccountId.get(accountId);
    if (decimals === undefined) continue;

    const transactionType = row.transactionType === 'income' ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense;
    const transaction = firstByFallbackKey.get(
      fallbackKey({ accountId, date: row.date, amount: row.amount, decimals, transactionType, timezone }),
    );
    if (transaction) duplicates.push(toDuplicateMatch({ row, transaction, matchType: 'exact', timezone }));
  }

  return duplicates;
}

/** The amount is keyed at the account currency's `decimals`, rounded half-up, so both sides compare one value. */
function fallbackKey({
  accountId,
  date,
  amount,
  decimals,
  transactionType,
  timezone,
}: {
  accountId: string;
  date: string;
  amount: Money | number;
  decimals: number;
  transactionType: TRANSACTION_TYPES;
  timezone: string;
}): string {
  return `${accountId}:${importDayKey({ iso: date, timezone })}:${duplicateAmountKey({ amount, decimals })}:${transactionType}`;
}

function toDuplicateMatch({
  row,
  transaction,
  matchType,
  timezone,
}: {
  row: ParsedTransactionRow;
  transaction: Transactions.default;
  matchType: DuplicateMatch['matchType'];
  timezone: string;
}): DuplicateMatch {
  return {
    rowIndex: row.rowIndex,
    importedTransaction: row,
    existingTransaction: {
      id: transaction.id,
      date: importDayKey({ iso: new Date(transaction.time).toISOString(), timezone }),
      amount: transaction.amount.toNumber(),
      note: transaction.note || '',
      accountId: transaction.accountId,
    },
    matchType,
    confidence: 100,
  };
}
