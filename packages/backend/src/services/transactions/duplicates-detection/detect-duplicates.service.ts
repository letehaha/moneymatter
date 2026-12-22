import { parseImportDate } from '@bt/shared/import-export/date-engine';
import { ACCOUNT_TYPES, type Decimal, TRANSACTION_TYPES } from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { zonedDayEnd, zonedDayStart } from '@common/utils/date';
import * as Accounts from '@models/accounts.model';
import * as Transactions from '@models/transactions.model';
import { getSeamStart } from '@services/accounts/seam';
import { importDayKey } from '@services/import-export/core/duplicates/import-day-key';
import { matchBankRows } from '@services/import-export/core/duplicates/match-bank-rows';
import { anchorImportDate } from '@services/import-export/core/parse/anchor-import-date';

import { duplicateAmountKey } from './amount-key';

/**
 * Generic transaction interface for duplicate detection.
 * Any service can use this by mapping their transaction format to this interface.
 */
export interface TransactionToCheck {
  /** Date in YYYY-MM-DD or YYYY-MM-DD HH:MM:SS format */
  date: string;
  /** Absolute amount as a decimal. It is rounded to the account currency's decimals before it is compared. */
  amount: number;
  /** Transaction type */
  type: 'income' | 'expense';
}

/**
 * Existing transaction that matched as a duplicate
 */
interface ExistingTransactionMatch {
  id: string;
  date: string;
  /** Absolute decimal at the account currency's decimals. */
  amount: Decimal;
  note: string;
}

/**
 * A duplicate match result.
 * Generic over T to preserve the original transaction data.
 */
interface DuplicateMatch<T> {
  /** Index in the input transactions array */
  index: number;
  /** The incoming transaction that was checked */
  incoming: T;
  /** The existing transaction in the database that it matches */
  existing: ExistingTransactionMatch;
}

interface DetectDuplicatesParams<T extends TransactionToCheck> {
  userId: number;
  accountId: string;
  /** Transactions to check for duplicates */
  transactions: T[];
  /** IANA zone the incoming dates are calendar days of. */
  timezone?: string;
}

/**
 * Detect duplicate transactions by comparing against existing transactions in an account.
 *
 * Matching criteria:
 * - Same date (day only, ignores time)
 * - Same amount, after rounding the incoming one to the account currency's decimals
 * - Same transaction type (income/expense)
 *
 * On a bank account only the user's own rows match this way; the rows the bank synced go to
 * `matchBankRows`, one to one within a week.
 *
 * This is intentionally simple and doesn't use description matching because:
 * - Bank statements often have different description formats
 * - Users may have manually entered transactions with different notes
 * - False negatives are preferable to false positives (better to import a duplicate than skip a valid transaction)
 */
export async function detectDuplicates<T extends TransactionToCheck>({
  userId,
  accountId,
  transactions,
  timezone = 'UTC',
}: DetectDuplicatesParams<T>): Promise<DuplicateMatch<T>[]> {
  const duplicates: DuplicateMatch<T>[] = [];

  if (transactions.length === 0) {
    return duplicates;
  }

  // The account's own currency sets the scale the amounts are compared at. An account the user
  // does not own has no transactions of theirs to match.
  const account = await Accounts.getAccountById({ userId, id: accountId });
  if (!account) {
    return duplicates;
  }
  const decimals = await getCurrencyDecimals({ userId: account.userId, code: account.currencyCode });
  const isBankAccount = account.type !== ACCOUNT_TYPES.system;

  // Get date range from transactions
  const dates = transactions.map((t) => t.date.split(' ')[0]!);
  const minDate = dates.reduce((a, b) => (a < b ? a : b));
  const maxDate = dates.reduce((a, b) => (a > b ? a : b));

  // Fetch existing transactions in the date range for this account
  const existingTransactions = await Transactions.findWithFilters({
    access: { creator: userId },
    accountIds: [accountId],
    startDate: zonedDayStart({ day: minDate, timezone }).toISOString(),
    endDate: zonedDayEnd({ day: maxDate, timezone }).toISOString(),
    completeness: { cap: { limit: 10000, onTruncated: 'log' } },
    // Planned rows are merge targets for incoming rows, not duplicates of them.
    planned: 'exclude',
    // A balance adjustment is a real stored row an import can land on top of, so it stays
    // in the set the incoming rows are compared against.
    balanceAdjustments: 'include',
  });

  // Build lookup map for efficient matching: key = "date:amount:type"
  const existingMap = new Map<string, Transactions.default[]>();
  for (const tx of existingTransactions) {
    if (isBankAccount && tx.accountType !== ACCOUNT_TYPES.system) continue;
    const dateStr = importDayKey({ iso: new Date(tx.time).toISOString(), timezone });
    const type = tx.transactionType === TRANSACTION_TYPES.income ? 'income' : 'expense';
    const key = `${dateStr}:${duplicateAmountKey({ amount: tx.amount, decimals })}:${type}`;

    if (!existingMap.has(key)) {
      existingMap.set(key, []);
    }
    existingMap.get(key)!.push(tx);
  }

  // Check each transaction for duplicates
  for (let i = 0; i < transactions.length; i++) {
    const tx = transactions[i]!;
    const dateStr = tx.date.split(' ')[0]!;
    const key = `${dateStr}:${duplicateAmountKey({ amount: tx.amount, decimals })}:${tx.type}`;

    const candidates = existingMap.get(key);
    if (!candidates || candidates.length === 0) {
      continue;
    }

    // Found at least one match - use the first one
    const bestMatch = candidates[0]!;

    duplicates.push({
      index: i,
      incoming: tx,
      existing: {
        id: bestMatch.id,
        date: importDayKey({ iso: new Date(bestMatch.time).toISOString(), timezone }),
        amount: bestMatch.amount.abs().toNumber(),
        note: bestMatch.note || '',
      },
    });
  }

  if (!isBankAccount) return duplicates;

  const flaggedIndices = new Set(duplicates.map(({ index }) => index));
  const bankMatches = await matchBankRows({
    userId,
    fileRows: transactions.flatMap((tx, index) => {
      const parsed = parseImportDate({ value: tx.date, format: { fieldOrder: 'day-first' } });
      if (flaggedIndices.has(index) || !parsed) return [];
      const time = anchorImportDate({ parsed, timezone });
      return [
        {
          key: index,
          accountId,
          transactionType: tx.type === 'income' ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense,
          amount: tx.amount,
          time,
          day: importDayKey({ iso: time.toISOString(), timezone }),
        },
      ];
    }),
    bankSeamStartByAccountId: new Map([[accountId, getSeamStart({ account })]]),
    decimalsByAccountId: new Map([[accountId, decimals]]),
    timezone,
  });
  for (const { key, transaction } of bankMatches) {
    duplicates.push({
      index: key,
      incoming: transactions[key]!,
      existing: {
        id: transaction.id,
        date: importDayKey({ iso: transaction.time.toISOString(), timezone }),
        amount: transaction.amount.abs().toNumber(),
        note: transaction.note || '',
      },
    });
  }

  return duplicates.toSorted((a, b) => a.index - b.index);
}
