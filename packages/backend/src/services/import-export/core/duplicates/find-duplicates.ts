import type { DuplicateMatch, ParsedTransactionRow } from '@bt/shared/types';
import { ACCOUNT_TYPES, TRANSACTION_TYPES } from '@bt/shared/types';
import { zonedDayEnd, zonedDayStart } from '@common/utils/date';
import * as Transactions from '@models/transactions.model';
import { duplicateAmountKey } from '@services/transactions/duplicates-detection/amount-key';

import { decimalsOfAccount, getAccountDecimals } from './get-account-decimals';
import { importDayKey } from './import-day-key';
import { findBankAccountSeams, matchBankRows } from './match-bank-rows';

interface FindDuplicatesParams {
  userId: number;
  validRows: ParsedTransactionRow[];
  accountNameToId: Map<string, string | null>;
  /** IANA zone whose calendar days rows and existing transactions are matched on. */
  timezone?: string;
}

/**
 * Find duplicate transactions by account + day + amount + type, exact or fuzzy by how close the
 * description is. On a bank account only the user's own rows match this way; the rows the bank
 * synced go to `matchBankRows`, one to one within a week.
 *
 * Amounts are keyed as decimals rounded to the account currency's decimals, so a row that
 * carries more digits than the account stores meets the stored amount it would be written as.
 */
export async function findDuplicates({
  userId,
  validRows,
  accountNameToId,
  timezone = 'UTC',
}: FindDuplicatesParams): Promise<DuplicateMatch[]> {
  const duplicates: DuplicateMatch[] = [];

  if (validRows.length === 0) {
    return duplicates;
  }

  // Get all account IDs that are already in the system (not null = not new)
  const existingAccountIds = new Set(Array.from(accountNameToId.values()).filter((id): id is string => id !== null));

  if (existingAccountIds.size === 0) {
    // All accounts are new, no duplicates possible
    return duplicates;
  }

  // Duplicate matching is day-granular (the keys below compare calendar days),
  // so the fetch window must cover whole days in `timezone`. `row.date` is an anchored
  // instant at an arbitrary time-of-day (e.g. local noon); flooring the min to
  // start-of-day and ceiling the max to end-of-day keeps an existing same-day
  // transaction in range no matter what hour either side falls on.
  const dates = validRows.map((r) => r.date);
  const minDay = importDayKey({ iso: dates.reduce((a, b) => (a < b ? a : b)), timezone });
  const maxDay = importDayKey({ iso: dates.reduce((a, b) => (a > b ? a : b)), timezone });

  const decimalsByAccountId = await getAccountDecimals({ accountIds: Array.from(existingAccountIds) });
  const bankSeamStartByAccountId = await findBankAccountSeams({ userId, accountIds: existingAccountIds });

  // Fetch existing transactions in the date range for these accounts
  const existingTransactions = await Transactions.findWithFilters({
    access: { creator: userId },
    accountIds: Array.from(existingAccountIds),
    startDate: zonedDayStart({ day: minDay, timezone }).toISOString(),
    endDate: zonedDayEnd({ day: maxDay, timezone }).toISOString(),
    completeness: { cap: { limit: 10000, onTruncated: 'log' } },
    // Planned rows are merge targets for incoming rows, not duplicates of them.
    planned: 'exclude',
    balanceAdjustments: 'include',
  });

  // Build lookup maps for efficient matching
  const exactMatchMap = new Map<string, Transactions.default[]>();
  for (const tx of existingTransactions) {
    if (bankSeamStartByAccountId.has(tx.accountId) && tx.accountType !== ACCOUNT_TYPES.system) continue;
    const decimals = decimalsOfAccount({ decimalsByAccountId, accountId: tx.accountId });
    const dateStr = importDayKey({ iso: new Date(tx.time).toISOString(), timezone });
    const key = `${tx.accountId}:${dateStr}:${duplicateAmountKey({ amount: tx.amount, decimals })}`;

    if (!exactMatchMap.has(key)) {
      exactMatchMap.set(key, []);
    }
    exactMatchMap.get(key)!.push(tx);
  }

  // Check each valid row for duplicates
  for (const row of validRows) {
    const accountId = accountNameToId.get(row.accountName);
    if (accountId === null || accountId === undefined) {
      // Account doesn't exist yet, can't be a duplicate
      continue;
    }

    const decimals = decimalsByAccountId.get(accountId);
    if (decimals === undefined) {
      // Unknown account id
      continue;
    }

    // `row.date` is a full ISO instant, but existing transactions are keyed by
    // calendar day above — normalise the row to the same day granularity so a
    // same-day match still lands in the same bucket.
    const rowDateStr = importDayKey({ iso: new Date(row.date).toISOString(), timezone });
    const key = `${accountId}:${rowDateStr}:${duplicateAmountKey({ amount: row.amount, decimals })}`;
    const candidates = exactMatchMap.get(key) || [];

    if (candidates.length === 0) {
      continue;
    }

    // Check transaction type matches
    const expectedType = row.transactionType === 'income' ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense;

    const typeMatchedCandidates = candidates.filter((tx) => tx.transactionType === expectedType);

    if (typeMatchedCandidates.length === 0) {
      continue;
    }

    // Check for exact match first
    let bestMatch: Transactions.default | null = null;
    let matchType: 'exact' | 'fuzzy' = 'exact';
    let confidence = 100;

    // If there's only one candidate with matching type, it's likely a duplicate
    if (typeMatchedCandidates.length === 1) {
      bestMatch = typeMatchedCandidates[0]!;
      // Lower confidence if descriptions are very different
      if (row.description && bestMatch.note) {
        const similarity = calculateSimilarity(row.description, bestMatch.note);
        if (similarity < 50) {
          matchType = 'fuzzy';
          confidence = 70 + Math.floor(similarity * 0.3);
        }
      }
    } else {
      // Multiple candidates - try to find best match by description
      let bestSimilarity = 0;
      for (const candidate of typeMatchedCandidates) {
        if (row.description && candidate.note) {
          const similarity = calculateSimilarity(row.description, candidate.note);
          if (similarity > bestSimilarity) {
            bestSimilarity = similarity;
            bestMatch = candidate;
          }
        } else if (!bestMatch) {
          bestMatch = candidate;
        }
      }

      if (bestMatch) {
        if (bestSimilarity >= 80) {
          matchType = 'exact';
          confidence = 95;
        } else if (bestSimilarity >= 50) {
          matchType = 'fuzzy';
          confidence = 70 + Math.floor(bestSimilarity * 0.3);
        } else {
          matchType = 'fuzzy';
          confidence = 60;
        }
      }
    }

    if (bestMatch) {
      duplicates.push({
        rowIndex: row.rowIndex,
        importedTransaction: row,
        existingTransaction: {
          id: bestMatch.id,
          date: importDayKey({ iso: new Date(bestMatch.time).toISOString(), timezone }),
          amount: bestMatch.amount.toNumber(),
          note: bestMatch.note || '',
          accountId: bestMatch.accountId,
        },
        matchType,
        confidence,
      });
    }
  }

  const flaggedRowIndices = new Set(duplicates.map((duplicate) => duplicate.rowIndex));
  const rowByIndex = new Map(validRows.map((row) => [row.rowIndex, row]));
  const bankMatches = await matchBankRows({
    userId,
    fileRows: validRows.flatMap((row) => {
      const accountId = accountNameToId.get(row.accountName);
      if (!accountId || flaggedRowIndices.has(row.rowIndex)) return [];
      return [
        {
          key: row.rowIndex,
          accountId,
          transactionType: row.transactionType === 'income' ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense,
          amount: row.amount,
          time: new Date(row.date),
          day: importDayKey({ iso: new Date(row.date).toISOString(), timezone }),
        },
      ];
    }),
    bankSeamStartByAccountId,
    decimalsByAccountId,
    timezone,
  });
  for (const { key, transaction, daysApart } of bankMatches) {
    duplicates.push({
      rowIndex: key,
      importedTransaction: rowByIndex.get(key)!,
      existingTransaction: {
        id: transaction.id,
        date: importDayKey({ iso: transaction.time.toISOString(), timezone }),
        amount: transaction.amount.toNumber(),
        note: transaction.note || '',
        accountId: transaction.accountId,
      },
      matchType: daysApart === 0 ? 'exact' : 'fuzzy',
      confidence: daysApart === 0 ? 100 : 70,
    });
  }

  return duplicates;
}

/**
 * Calculate similarity between two strings using Levenshtein distance
 * Returns a value between 0 (no match) and 100 (exact match)
 */
function calculateSimilarity(str1: string, str2: string): number {
  const s1 = str1.toLowerCase().trim();
  const s2 = str2.toLowerCase().trim();

  if (s1 === s2) return 100;
  if (s1.length === 0 || s2.length === 0) return 0;

  const maxLen = Math.max(s1.length, s2.length);
  const distance = levenshteinDistance(s1, s2);

  return Math.round(((maxLen - distance) / maxLen) * 100);
}

function levenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;

  // Create matrix
  const dp: number[][] = Array(m + 1)
    .fill(null)
    .map(() => Array(n + 1).fill(0));

  // Initialize first row and column
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;

  // Fill matrix
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (s1[i - 1] === s2[j - 1]) {
        dp[i]![j] = dp[i - 1]![j - 1]!;
      } else {
        dp[i]![j] = 1 + Math.min(dp[i - 1]![j]!, dp[i]![j - 1]!, dp[i - 1]![j - 1]!);
      }
    }
  }

  return dp[m]![n]!;
}
