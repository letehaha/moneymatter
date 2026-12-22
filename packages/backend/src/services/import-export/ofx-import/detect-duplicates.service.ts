import type { DuplicateMatch, ParsedTransactionRow } from '@bt/shared/types';
import { ACCOUNT_TYPES, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { zonedDayEnd, zonedDayStart } from '@common/utils/date';
import { findTransactions } from '@models/transactions-query';
import * as Transactions from '@models/transactions.model';
import { decimalsOfAccount, getAccountDecimals } from '@services/import-export/core/duplicates/get-account-decimals';
import { importDayKey } from '@services/import-export/core/duplicates/import-day-key';
import {
  findBankAccountSeams,
  type MatchedBankRow,
  matchBankRows,
} from '@services/import-export/core/duplicates/match-bank-rows';
import { duplicateAmountKey } from '@services/transactions/duplicates-detection/amount-key';
import { Op, Sequelize } from 'sequelize';

import { readOfxUpload } from './upload-cache';

const MERGED_ORIGINAL_ID = `"externalData"#>>'{manualMatch,original,originalId}'`;

/**
 * Trashed and reconciliation-removed rows still hold their (accountId, originalId) unique slot. A row
 * merged into a bank row keeps its file id only in the merge marker, and an Unmatch writes it back.
 */
export const findTransactionsByOriginalIds = ({ userId, originalIds }: { userId: number; originalIds: string[] }) =>
  findTransactions({
    where: {
      [Op.or]: [
        { originalId: { [Op.in]: originalIds } },
        Sequelize.where(Sequelize.literal(MERGED_ORIGINAL_ID), { [Op.in]: originalIds }),
      ],
    },
    paranoid: false,
    planned: 'include',
    access: { creator: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
  });

/** `accountId:originalId` for the row's own id and the file id its merge marker keeps. */
export const originalIdKeysOf = ({ transaction }: { transaction: Transactions.default }): string[] =>
  [transaction.originalId, transaction.externalData?.manualMatch?.original.originalId]
    .filter((id): id is string => !!id)
    .map((id) => `${transaction.accountId}:${id}`);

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
  const bankSeamStartByAccountId = await findBankAccountSeams({
    userId,
    accountIds: [...accountNameToId.values()].filter((id): id is string => !!id),
  });

  for (const row of validRows) {
    const accountId = accountNameToId.get(row.accountName);
    if (!accountId) continue;
    // A FITID is authoritative: an unmatched one never goes to the fallback rules below.
    if (row.originalId) rowsByOriginalId.set(`${accountId}:${row.originalId}`, row);
    else fallbackRows.push(row);
  }

  const claimedBankRowIds = new Set<string>();
  if (rowsByOriginalId.size > 0) {
    const originalIds = [...new Set([...rowsByOriginalId.values()].map((row) => row.originalId!))];
    const matches = await findTransactionsByOriginalIds({ userId, originalIds });

    for (const transaction of matches) {
      for (const key of originalIdKeysOf({ transaction })) {
        const row = rowsByOriginalId.get(key);
        if (!row) continue;
        duplicates.push(toDuplicateMatch({ row, transaction, matchType: 'originalId', timezone }));
        rowsByOriginalId.delete(key);
        claimedBankRowIds.add(transaction.id);
      }
    }
  }

  // Bank rows carry the bank's id, so on a bank account an unmatched FITID still meets them by amount and day.
  const bankCandidates = [...rowsByOriginalId.values()];

  if (fallbackRows.length > 0) {
    duplicates.push(
      ...(await findFallbackDuplicates({ userId, fallbackRows, accountNameToId, bankSeamStartByAccountId, timezone })),
    );
  }

  const flaggedRowIndices = new Set(duplicates.map(({ rowIndex }) => rowIndex));
  bankCandidates.push(...fallbackRows.filter((row) => !flaggedRowIndices.has(row.rowIndex)));
  if (bankCandidates.length === 0) return duplicates;

  const rowByIndex = new Map(bankCandidates.map((row) => [row.rowIndex, row]));
  const bankMatches = await matchBankRows({
    userId,
    fileRows: bankCandidates.map((row) => ({
      key: row.rowIndex,
      accountId: accountNameToId.get(row.accountName)!,
      transactionType: row.transactionType === 'income' ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense,
      amount: row.amount,
      time: new Date(row.date),
      day: importDayKey({ iso: row.date, timezone }),
    })),
    bankSeamStartByAccountId,
    decimalsByAccountId: await getAccountDecimals({ accountIds: bankSeamStartByAccountId.keys() }),
    timezone,
    claimedBankRowIds,
  });
  for (const { key, transaction, daysApart } of bankMatches) {
    duplicates.push(
      toDuplicateMatch({
        row: rowByIndex.get(key)!,
        transaction,
        matchType: daysApart === 0 ? 'exact' : 'fuzzy',
        timezone,
      }),
    );
  }

  return duplicates;
}

async function findFallbackDuplicates({
  userId,
  fallbackRows,
  accountNameToId,
  bankSeamStartByAccountId,
  timezone,
}: {
  userId: number;
  fallbackRows: ParsedTransactionRow[];
  accountNameToId: Map<string, string | null>;
  bankSeamStartByAccountId: Map<string, Date | null>;
  timezone: string;
}): Promise<DuplicateMatch[]> {
  const duplicates: DuplicateMatch[] = [];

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
    if (bankSeamStartByAccountId.has(transaction.accountId) && transaction.accountType !== ACCOUNT_TYPES.system) {
      continue;
    }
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
  transaction: MatchedBankRow;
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
    confidence: matchType === 'fuzzy' ? 70 : 100,
  };
}
