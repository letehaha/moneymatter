import {
  SORT_DIRECTIONS,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  TRANSFER_SCORE_FILTERS,
  type TransferScoreFilter,
  type TransferSuggestionPair,
} from '@bt/shared/types';
import { Money } from '@common/types/money';
import Transactions from '@models/transactions.model';
import { getDismissalsForUser } from '@models/transfer-suggestion-dismissals.model';
import { getValuationTarget } from '@services/accounts/valuation-row';
import { getTransactions } from '@services/transactions/get-transactions';
import {
  type TransferPairReview,
  aiReviewTransferMatches,
  transferPairKey,
} from '@services/transactions/transactions-linking/ai-review-transfer-matches';
import { addDays, endOfDay, startOfDay, subDays } from 'date-fns';

import { MS_PER_DAY, RECOMMENDATION_DAYS_RANGE, RECOMMENDATION_PERCENT_RANGE } from './constants';
import { calculateConfidence } from './transfer-confidence';

const MAX_MATCHES_PER_EXPENSE = 4;
/** Below this the pair is a coincidence of amount and date, not worth showing. */
const MIN_CONFIDENCE = TRANSFER_SCORE_FILTERS.all;
const EXACT_CONFIDENCE = TRANSFER_SCORE_FILTERS.exact;

interface BulkScanMatch {
  transaction: Transactions;
  confidence: number;
  ai?: TransferPairReview;
}

interface BulkScanItem {
  expense: Transactions;
  matches: BulkScanMatch[];
}

interface BulkScanResult {
  total: number;
  items: BulkScanItem[];
  counts: Record<TransferScoreFilter, number>;
  exactPairs: TransferSuggestionPair[];
}

const verdictRank = (match: { ai?: TransferPairReview }) => (match.ai?.verdict === 'likely' ? 0 : 1);

const emptyResult = (): BulkScanResult => ({
  total: 0,
  items: [],
  counts: countByScoreFilter({ items: [] }),
  exactPairs: [],
});

function countByScoreFilter({ items }: { items: BulkScanItem[] }): Record<TransferScoreFilter, number> {
  const countAtOrAbove = ({ floor }: { floor: number }) =>
    items.filter(({ matches }) => matches.some((match) => match.confidence >= floor)).length;
  return {
    all: countAtOrAbove({ floor: TRANSFER_SCORE_FILTERS.all }),
    high: countAtOrAbove({ floor: TRANSFER_SCORE_FILTERS.high }),
    exact: countAtOrAbove({ floor: TRANSFER_SCORE_FILTERS.exact }),
  };
}

/**
 * Linking runs as one database transaction, so a batch that uses an income twice would fail whole.
 * An expense with several 100% matches is left for the user to pick from.
 */
function findExactPairs({ items }: { items: BulkScanItem[] }): TransferSuggestionPair[] {
  const exactByExpense = items.map(({ expense, matches }) => ({
    expenseId: expense.id,
    incomeIds: matches.filter((match) => match.confidence >= EXACT_CONFIDENCE).map((match) => match.transaction.id),
  }));
  const timesIncomeIsExact = new Map<string, number>();
  for (const { incomeIds } of exactByExpense) {
    for (const id of incomeIds) timesIncomeIsExact.set(id, (timesIncomeIsExact.get(id) ?? 0) + 1);
  }
  return exactByExpense
    .filter(({ incomeIds }) => incomeIds.length === 1 && timesIncomeIsExact.get(incomeIds[0]!) === 1)
    .map(({ expenseId, incomeIds }) => ({ expenseId, incomeId: incomeIds[0]! }));
}

function isEligibleCandidate({
  tx,
  allowedTransferNatures,
}: {
  tx: Transactions;
  allowedTransferNatures: TRANSACTION_TRANSFER_NATURE[];
}): boolean {
  return (
    (!tx.splits || tx.splits.length === 0) &&
    allowedTransferNatures.includes(tx.transferNature as TRANSACTION_TRANSFER_NATURE) &&
    !getValuationTarget({ transaction: tx })
  );
}

/**
 * Scans the expenses of a date range for incomes on other accounts that could be the other leg
 * of a transfer (±10% in base currency, ±14 days), scores each pair and leaves out the pairs the
 * user dismissed. Reads only: nothing is linked or stored.
 */
export async function bulkScanTransferRecommendations({
  userId,
  from,
  to,
  limit,
  offset,
  includeOutOfWallet,
  aiReview,
  minConfidence,
}: {
  userId: number;
  from: string;
  to: string;
  limit: number;
  offset: number;
  includeOutOfWallet: boolean;
  aiReview: boolean;
  minConfidence: number;
}): Promise<BulkScanResult> {
  const dateFromParsed = startOfDay(new Date(from));
  const dateToParsed = endOfDay(new Date(to));

  // Transfer natures to include in the scan
  const allowedTransferNatures = [TRANSACTION_TRANSFER_NATURE.not_transfer];
  if (includeOutOfWallet) {
    allowedTransferNatures.push(TRANSACTION_TRANSFER_NATURE.transfer_out_wallet);
  }

  // 1. Fetch all expense transactions in the date range that are NOT linked transfers/refunds
  // When includeOutOfWallet, we can't use excludeTransfer (it excludes everything except not_transfer),
  // so we skip the filter and post-filter by allowed natures instead.
  const expenses = (await getTransactions({
    userId,
    from: 0,
    limit: Infinity, // fetch all in range — Infinity bypasses the default limit of 20
    transactionType: TRANSACTION_TYPES.expense,
    excludeTransfer: !includeOutOfWallet,
    excludeRefunds: true,
    isPlanned: false,
    startDate: dateFromParsed.toISOString(),
    endDate: dateToParsed.toISOString(),
    order: SORT_DIRECTIONS.desc,
  })) as Transactions[];

  if (expenses.length === 0) {
    return emptyResult();
  }

  // Filter out parent transactions with splits and non-allowed transfer natures
  const eligibleExpenses = expenses.filter((tx) => isEligibleCandidate({ tx, allowedTransferNatures }));

  if (eligibleExpenses.length === 0) {
    return emptyResult();
  }

  // 2. Fetch all income candidates in expanded date range
  // Expand by ±14 days to catch matches for expenses near the boundaries
  const incomeStartDate = subDays(dateFromParsed, RECOMMENDATION_DAYS_RANGE);
  const incomeEndDate = addDays(dateToParsed, RECOMMENDATION_DAYS_RANGE);

  const incomes = (await getTransactions({
    userId,
    from: 0,
    limit: Infinity,
    transactionType: TRANSACTION_TYPES.income,
    excludeTransfer: !includeOutOfWallet,
    excludeRefunds: true,
    isPlanned: false,
    startDate: incomeStartDate.toISOString(),
    endDate: incomeEndDate.toISOString(),
    order: SORT_DIRECTIONS.desc,
  })) as Transactions[];

  // Filter out parent transactions with splits and non-allowed transfer natures
  const eligibleIncomes = incomes.filter((tx) => isEligibleCandidate({ tx, allowedTransferNatures }));

  // 3. Load dismissed pairs to filter them out (scoped to relevant expenses)
  const eligibleExpenseIds = eligibleExpenses.map((e) => e.id);
  const dismissals = await getDismissalsForUser({ userId, expenseTransactionIds: eligibleExpenseIds });
  const dismissedPairsSet = new Set(dismissals.map((d) => `${d.expenseTransactionId}:${d.incomeTransactionId}`));

  // 4. Match expenses to incomes in-memory
  let results: BulkScanItem[] = [];

  for (const expense of eligibleExpenses) {
    const lower = expense.refAmount.multiply(1 - RECOMMENDATION_PERCENT_RANGE);
    const lowerBound = lower.isNegative() ? Money.zero() : lower;
    const upperBound = expense.refAmount.multiply(1 + RECOMMENDATION_PERCENT_RANGE);
    const expenseTime = new Date(expense.time);

    const matchCandidates: BulkScanMatch[] = [];

    for (const income of eligibleIncomes) {
      // Skip dismissed pairs
      if (dismissedPairsSet.has(`${expense.id}:${income.id}`)) continue;

      // Different account
      if (income.accountId === expense.accountId) continue;

      // Amount within ±10%
      if (income.refAmount.lessThan(lowerBound) || income.refAmount.greaterThan(upperBound)) continue;

      // Date within ±14 days
      const incomeTime = new Date(income.time);
      const daysDiff = Math.abs(expenseTime.getTime() - incomeTime.getTime()) / MS_PER_DAY;
      if (daysDiff > RECOMMENDATION_DAYS_RANGE) continue;

      const confidence = calculateConfidence({
        expenseRefAmount: expense.refAmount,
        matchRefAmount: income.refAmount,
        expenseTime,
        matchTime: incomeTime,
        expenseCurrency: expense.currencyCode,
        matchCurrency: income.currencyCode,
      });

      if (confidence < MIN_CONFIDENCE) continue;

      matchCandidates.push({ transaction: income, confidence });
    }

    if (matchCandidates.length > 0) {
      // Sort by confidence descending
      matchCandidates.sort((a, b) => b.confidence - a.confidence);
      results.push({
        expense,
        matches: matchCandidates.slice(0, MAX_MATCHES_PER_EXPENSE),
      });
    }
  }

  // 5. Sort results by expense date descending (newest first)
  results.sort((a, b) => new Date(b.expense.time).getTime() - new Date(a.expense.time).getTime());

  if (aiReview) {
    const reviews = await aiReviewTransferMatches({
      userId,
      pairs: results.flatMap(({ expense, matches }) =>
        matches.map(({ transaction }) => ({ expenseId: expense.id, incomeId: transaction.id })),
      ),
    });
    results = results
      .map(({ expense, matches }) => ({
        expense,
        matches: matches
          .map((match) => ({
            ...match,
            ai: reviews.get(transferPairKey({ expenseId: expense.id, incomeId: match.transaction.id })),
          }))
          .filter((match) => match.ai?.verdict !== 'unlikely')
          .toSorted((a, b) => verdictRank(a) - verdictRank(b) || b.confidence - a.confidence),
      }))
      .filter(({ matches }) => matches.length > 0);
  }

  const counts = countByScoreFilter({ items: results });
  const exactPairs = findExactPairs({ items: results });
  const filtered = results
    .map(({ expense, matches }) => ({ expense, matches: matches.filter((match) => match.confidence >= minConfidence) }))
    .filter(({ matches }) => matches.length > 0);

  // 6. Apply pagination. A reviewed scan answers in one page, so paging never re-runs the AI.
  return {
    total: filtered.length,
    items: aiReview ? filtered : filtered.slice(offset, offset + limit),
    counts,
    exactPairs,
  };
}
