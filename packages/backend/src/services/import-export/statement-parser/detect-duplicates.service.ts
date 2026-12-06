import type { ExtractedTransaction, StatementDuplicateMatch } from '@bt/shared/types';
import { detectDuplicates as genericDetectDuplicates } from '@root/services/transactions/duplicates-detection/detect-duplicates.service';

interface DetectDuplicatesParams {
  userId: number;
  accountId: string;
  transactions: ExtractedTransaction[];
  timezone: string;
}

/**
 * Detect duplicate transactions for statement import.
 *
 * Extracted amounts are decimals (same format execute-import accepts), and so is the generic
 * matcher's input and output, which rounds them to the account currency's decimals itself.
 */
export async function detectDuplicates({
  userId,
  accountId,
  transactions,
  timezone,
}: DetectDuplicatesParams): Promise<StatementDuplicateMatch[]> {
  const duplicates = await genericDetectDuplicates({ userId, accountId, transactions, timezone });

  return duplicates.map((d) => ({
    transactionIndex: d.index,
    extractedTransaction: transactions[d.index]!,
    existingTransaction: d.existing,
  }));
}
