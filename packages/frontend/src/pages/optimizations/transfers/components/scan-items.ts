import { TRANSFER_SCORE_FILTERS, type BulkTransferScanItem, type TransferSuggestionPair } from '@bt/shared/types';

export function getConfidenceColors({ confidence }: { confidence: number }): { bg: string; text: string } {
  if (confidence >= TRANSFER_SCORE_FILTERS.high) return { bg: 'bg-success-text', text: 'text-success-text' };
  if (confidence >= TRANSFER_SCORE_FILTERS.all) return { bg: 'bg-warning-text', text: 'text-warning-text' };
  return { bg: 'bg-destructive-text', text: 'text-destructive-text' };
}

/** Keeps the matches scoring at least `minConfidence`; an expense left with none drops out. */
export function filterItemsByScore({
  items,
  minConfidence,
}: {
  items: BulkTransferScanItem[];
  minConfidence: number;
}): BulkTransferScanItem[] {
  return items
    .map((item) => ({ ...item, matches: item.matches.filter((match) => match.confidence >= minConfidence) }))
    .filter((item) => item.matches.length > 0);
}

/** Drops the linked expenses, and the linked incomes from every other expense's matches. */
export function removeLinkedPairs({
  items,
  pairs,
}: {
  items: BulkTransferScanItem[];
  pairs: TransferSuggestionPair[];
}): BulkTransferScanItem[] {
  const expenseIds = new Set<string>(pairs.map((pair) => pair.expenseId));
  const incomeIds = new Set<string>(pairs.map((pair) => pair.incomeId));
  return items
    .filter((item) => !expenseIds.has(item.expense.id))
    .map((item) => ({ ...item, matches: item.matches.filter((match) => !incomeIds.has(match.transaction.id)) }))
    .filter((item) => item.matches.length > 0);
}
