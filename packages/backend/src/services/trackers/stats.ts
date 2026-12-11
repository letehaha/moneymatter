import { type RecordId, TRACKER_LIMIT_KINDS, TRANSACTION_TYPES } from '@bt/shared/types';
import { getReportBaseCurrencyDecimals } from '@common/lib/currency-precision';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import Categories from '@models/categories.model';
import TrackerLines from '@models/tracker-lines.model';
import Trackers from '@models/trackers.model';
import { findTransactions } from '@models/transactions-query';
import type * as Transactions from '@models/transactions.model';
import { applyLoanPrincipalSpending } from '@services/loans/principal-spending';
import { excludeFromStatsWhere, moneyMovementWhere } from '@services/stats/stats-transactions';
import { includeLines } from '@services/trackers/get-trackers';
import { Op } from 'sequelize';

import { withTransaction } from '../common/with-transaction';
import { authorizeTrackerRead } from './authorize-tracker-access';
import { type TrackerRefundPair, fetchTrackerRefundPairs } from './utils/refund-pairs';
import { buildSharedTrackerMergeMap } from './utils/shared-category-merge-map';
import { loadTrackerLegs } from './utils/tracker-legs';

/** Sums in integer minor units at the tracker owner's base currency decimals. */
export interface StatsResponse {
  summary: {
    actualIncome: number;
    actualExpense: number;
    balance: number; // Net difference
    utilizationRate: null | number; // Percent of the limit reached (0-100+)
    transactionsCount: number;
    firstTransactionDate: string | null; // ISO date string of earliest transaction
    lastTransactionDate: string | null; // ISO date string of latest transaction
  };
  /** Minor units, in line `position` order. */
  lines: { lineId: RecordId; spent: number }[];
  /** Minor units of expenses no line matched. */
  otherSpent: number;
}

type TrackerLimit = { minor: number; kind: TRACKER_LIMIT_KINDS } | null;

const setUtilizationRate = ({ result, limit }: { result: StatsResponse; limit: TrackerLimit }) => {
  // A limit stored at a base with more decimals can round to 0 minor units at the current base.
  if (!limit || limit.minor <= 0) return;
  const { balance } = result.summary;
  const reached = limit.kind === TRACKER_LIMIT_KINDS.spending ? Math.max(0, -balance) : Math.max(0, balance);
  result.summary.utilizationRate = (reached / limit.minor) * 100;
};

interface ExpenseEntry {
  categoryId: string | null;
  minor: number;
}

export const getResponseInitialState = (): StatsResponse => ({
  summary: {
    actualIncome: 0,
    actualExpense: 0,
    balance: 0, // Net difference
    utilizationRate: null, // Percentage used (0-100)
    transactionsCount: 0,
    firstTransactionDate: null,
    lastTransactionDate: null,
  },
  lines: [],
  otherSpent: 0,
});

/**
 * An expense lands in the first line (by position, then id) whose categories contain its category.
 * ponytail: refund netting is not applied to line totals or `otherSpent`.
 */
const splitExpensesByLines = ({
  lines,
  expenses,
}: {
  lines: TrackerLines[];
  expenses: ExpenseEntry[];
}): Pick<StatsResponse, 'lines' | 'otherSpent'> => {
  const totals = lines.map((line) => ({ lineId: line.id, spent: 0 }));
  const lineIndexByCategory = new Map<string, number>();
  lines.forEach((line, index) => {
    for (const category of line.categories ?? []) {
      if (!lineIndexByCategory.has(category.id)) lineIndexByCategory.set(category.id, index);
    }
  });

  let otherSpent = 0;
  for (const { categoryId, minor } of expenses) {
    const index = categoryId === null ? undefined : lineIndexByCategory.get(categoryId);
    if (index === undefined) otherSpent += minor;
    else totals[index]!.spent += minor;
  }

  return { lines: totals, otherSpent };
};

/** A `write` recipient's attached transactions carry their own category ids; lines hold the owner's. */
const buildCategoryCanonicalizer = async ({
  ownerUserId,
  transactions,
}: {
  ownerUserId: number;
  transactions: Pick<Transactions.default, 'userId'>[];
}): Promise<(categoryId: RecordId) => RecordId> => {
  const userIds = new Set([ownerUserId, ...transactions.map((tx) => tx.userId)]);
  if (userIds.size === 1) return (categoryId) => categoryId;

  const categories = (await Categories.findAll({
    where: { userId: { [Op.in]: [...userIds] } },
    attributes: ['id', 'key', 'parentId', 'userId'],
    raw: true,
  })) as unknown as { id: RecordId; key: string | null; parentId: RecordId | null; userId: number }[];
  const mergeMap = buildSharedTrackerMergeMap({ categories, ownerUserId });
  return (categoryId) => mergeMap.get(categoryId) ?? categoryId;
};

/**
 * Junction-only scope on the transaction lookup: any row in `TrackerTransactions` for
 * this tracker is counted, regardless of `Transactions.userId`. This is what lets a
 * `write` recipient's attached transactions contribute to the shared-tracker totals
 * (income/expense/balance/utilization). The caller's authorization happens upstream
 * via `authorizeTrackerRead`, so we trust the trackerId scope here.
 *
 * Planned rows are the exception to the junction-only scope: only the caller's own
 * plans count, so a recipient's totals never include the owner's plans.
 */
const getLinkedTransactionsStats = async ({
  trackerId,
  callerUserId,
  lines,
  decimals,
}: {
  trackerId: string;
  callerUserId: number;
  lines: TrackerLines[];
  decimals: number;
}): Promise<StatsResponse> => {
  const trackerDetails = await findOrThrowNotFound({
    query: Trackers.findByPk(trackerId),
    message: t({ key: 'budgets.budgetNotFound' }),
  });

  const transactions: Pick<
    Transactions.default,
    'id' | 'time' | 'amount' | 'refAmount' | 'transactionType' | 'refundLinked' | 'categoryId' | 'userId'
  >[] = await applyLoanPrincipalSpending({
    rows: await findTransactions({
      where: { [Op.and]: [moneyMovementWhere, excludeFromStatsWhere] },
      access: { trackerScoped: [trackerId as RecordId] },
      completeness: 'all',
      planned: { visibleTo: callerUserId },
      balanceAdjustments: 'include',
      attributes: ['id', 'time', 'amount', 'refAmount', 'transactionType', 'refundLinked', 'categoryId', 'userId'],
    }),
    decimals,
  });

  const limit: TrackerLimit = trackerDetails.limitAmount
    ? { minor: trackerDetails.limitAmount.toMinorUnits({ decimals }), kind: trackerDetails.limitKind }
    : null;
  const { legsByTxId, resolveRefundTarget } = await loadTrackerLegs({
    tracker: trackerDetails,
    transactions,
    decimals,
  });
  const result = aggregateTransactionStats({
    transactions: transactions.map((tx) => ({
      time: tx.time,
      transactionType: tx.transactionType,
      minor: legsByTxId.get(tx.id)!.reduce((sum, leg) => sum + leg.minor, 0),
    })),
    limit,
  });
  await applyRefundAdjustments({
    countedTransactions: transactions,
    result,
    limit,
    decimals,
    isOriginalSideCounted: ({ pair }) => resolveRefundTarget({ pair }).counted,
  });

  const canonicalize = await buildCategoryCanonicalizer({ ownerUserId: trackerDetails.userId, transactions });

  const expenses = transactions
    .filter((tx) => tx.transactionType === TRANSACTION_TYPES.expense)
    .flatMap((tx) => legsByTxId.get(tx.id)!)
    .map((leg) => ({ categoryId: leg.categoryId && canonicalize(leg.categoryId), minor: leg.minor }));
  return { ...result, ...splitExpensesByLines({ lines, expenses }) };
};

/**
 * Helper to update date range in stats
 */
const updateDateRange = (result: StatsResponse, time: Date) => {
  const txDate = new Date(time).toISOString();
  if (!result.summary.firstTransactionDate || txDate < result.summary.firstTransactionDate) {
    result.summary.firstTransactionDate = txDate;
  }
  if (!result.summary.lastTransactionDate || txDate > result.summary.lastTransactionDate) {
    result.summary.lastTransactionDate = txDate;
  }
};

/**
 * Nets out refund pairs from actualIncome/actualExpense so a refund-income doesn't inflate
 * income and the matching expense reflects net spend (matching the global "Expenses Structure"
 * widget). For each refund where a side is in the tracker, we subtract the pair's `shareRefAmount`
 * from that side. Balance and utilizationRate are recomputed from the adjusted totals.
 */
const applyRefundAdjustments = async ({
  countedTransactions,
  result,
  limit,
  decimals,
  isOriginalSideCounted,
}: {
  countedTransactions: { id: string; refundLinked: boolean }[];
  result: StatsResponse;
  limit: TrackerLimit;
  decimals: number;
  isOriginalSideCounted: ({ pair }: { pair: TrackerRefundPair }) => boolean;
}): Promise<void> => {
  const pairs = await fetchTrackerRefundPairs({ countedTransactions, decimals });
  if (pairs.length === 0) return;

  for (const pair of pairs) {
    const adjustment = pair.shareRefAmount.toMinorUnits({ decimals });

    if (pair.originalInScope && isOriginalSideCounted({ pair })) {
      if (pair.originalTx.transactionType === TRANSACTION_TYPES.expense) {
        result.summary.actualExpense -= adjustment;
      } else {
        result.summary.actualIncome -= adjustment;
      }
    }

    if (pair.refundInScope) {
      if (pair.refundTx.transactionType === TRANSACTION_TYPES.expense) {
        result.summary.actualExpense -= adjustment;
      } else {
        result.summary.actualIncome -= adjustment;
      }
    }
  }

  result.summary.balance = result.summary.actualIncome - result.summary.actualExpense;
  setUtilizationRate({ result, limit });
};

/**
 * Helper to aggregate transaction stats
 */
const aggregateTransactionStats = ({
  transactions,
  limit,
}: {
  /** `minor` is the transaction's counted share in minor units of the base currency. */
  transactions: (Pick<Transactions.default, 'time' | 'transactionType'> & { minor: number })[];
  limit: TrackerLimit;
}): StatsResponse => {
  const result = transactions.reduce((acc, curr) => {
    const isExpense = curr.transactionType === TRANSACTION_TYPES.expense;

    if (isExpense) {
      acc.summary.actualExpense += curr.minor;
      acc.summary.balance -= curr.minor;
    } else {
      acc.summary.actualIncome += curr.minor;
      acc.summary.balance += curr.minor;
    }

    updateDateRange(acc, curr.time);
    return acc;
  }, getResponseInitialState());

  result.summary.transactionsCount = transactions.length;
  setUtilizationRate({ result, limit });

  return result;
};

/** The stats with the `decimals` their minor units are at, which the serializer needs to turn them into decimals. */
export interface TrackerStatsWithDecimals<TStats> {
  stats: TStats;
  decimals: number;
}

export const getTrackerStats = withTransaction(
  async ({
    userId,
    trackerId,
  }: {
    userId: number;
    trackerId: string;
  }): Promise<TrackerStatsWithDecimals<StatsResponse>> => {
    // Share-aware auth: recipient sees the same numbers the owner would (per PRD visibility decision).
    const { ownerUserId } = await authorizeTrackerRead({ userId, trackerId });

    const trackerDetails = await findOrThrowNotFound({
      query: Trackers.findByPk(trackerId, { attributes: ['id'], include: [includeLines] }),
      message: t({ key: 'budgets.budgetNotFound' }),
    });

    // The tracker's amounts are in its owner's base currency, whoever reads them.
    const decimals = await getReportBaseCurrencyDecimals({ userId: ownerUserId });

    const stats = await getLinkedTransactionsStats({
      trackerId,
      callerUserId: userId,
      lines: trackerDetails.lines ?? [],
      decimals,
    });

    return { stats, decimals };
  },
);
