import { type LegFilters, legMatchesFilters } from '@bt/shared/transactions/leg-filters';
import { type RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import RefundTransactions from '@models/refund-transactions.model';
import TransactionSplitTags from '@models/transaction-split-tags.model';
import TransactionSplits from '@models/transaction-splits.model';
import TransactionTags from '@models/transaction-tags.model';
import { findTransactions } from '@models/transactions-query';
import { refundShareRefAmount } from '@services/tx-refunds/refund-share';
import { Op } from 'sequelize';

/**
 * The category allocation engine shared by the spendings-by-categories, pivot, cash-flow and cumulative reports.
 *
 * Given a set of transactions it produces a flat list of signed, date-stamped contributions to
 * categories:
 *
 * - Split transactions distribute across their categories (see `allocateTransaction`); the legs'
 *   minor units always add up to the transaction's `refAmount`.
 * - Refunds emit a negative leg for the measured side of each pair, stamped with that side's own
 *   transaction date and only when that transaction is in the passed set. The refunded category
 *   is the targeted split's category, else the original's category.
 *
 * The engine stays grouping-agnostic: legs are keyed by the exact `categoryId` (null = the
 * uncategorized residual) and carry their transaction's type, so a report that shows income and
 * expenses side by side can sort them out from a single call. Each consumer maps a leg to its own
 * grouping key (root category, selected ancestor, exact subcategory) and decides whether to keep
 * the time axis.
 *
 * Refund legs are returned separately so a consumer can drop one whose category got no base leg:
 * a refund of a whole transaction whose splits consume its entire amount. A consumer that needs
 * both sides of a refund calls `resolveRefundPairs` and reads each side through `refundLegs`.
 *
 * Every leg carries its tags, so a tag filter keeps only the matching parts of a transaction.
 */

/** Minimal transaction shape the engine needs; both stats consumers already load these columns. */
interface AllocatableTransaction {
  id: string;
  amount: Money;
  refAmount: Money;
  categoryId: RecordId | null;
  transactionType: TRANSACTION_TYPES;
  time: Date | string;
  refundLinked: boolean;
}

/** One signed contribution to a category, stamped with the date it should be attributed to. */
export interface CategoryAllocationLeg {
  /** The transaction whose amount this leg books or nets against. */
  transactionId: string;
  /** Exact category id, or null for the uncategorized residual. */
  categoryId: string | null;
  /** Refund legs are negative; a base leg is too only when it absorbs a rounding residue. Integer minor units of the base currency. */
  minor: number;
  /** The date of the transaction this leg nets against. */
  time: Date;
  /** Type of the transaction this leg came from; a split leg inherits its parent transaction's. */
  transactionType: TRANSACTION_TYPES;
  tagIds: string[];
}

export interface CategoryAllocations {
  /** Spend, one leg per (primary/split) contribution. */
  base: CategoryAllocationLeg[];
  /** Negative refund adjustments; empty when `applyRefunds` is false or nothing is refunded. */
  refunds: CategoryAllocationLeg[];
}

/**
 * A refund pair resolved to the category each side of a report should net against.
 *
 * A refund always pairs one expense with one income (`createSingleRefund` rejects same-type pairs),
 * so both sides are named: an expense report nets against `expenseCategoryId` at `expenseTime`, an
 * income report against `incomeCategoryId` at `incomeTime`. A report that shows both sides (cash
 * flow) subtracts `minor` from each side in that side's own bucket.
 *
 * When the refund targets a split, that split belongs to the *original* transaction, so its
 * category replaces the original's on whichever of the two sides the original sits.
 *
 * The `…InScope` flags say whether that side's transaction was in the set handed to
 * `resolveRefundPairs`. Only an in-scope side is netted (`refundLegs` enforces it): a side fetched
 * just to resolve the pair contributed nothing to the caller's report, so netting it would invent money.
 *
 * Each side's tags are the tags of the leg it nets against: the targeted split's leg tags on the
 * original's side, else that side's transaction tags. Tags are resolved for in-scope sides only.
 *
 * Two siblings resolve refunds for other reports and stay separate on purpose: trackers'
 * `TrackerRefundPair` keys its scope flags on original/refund rather than expense/income, and the
 * pivot's `WholeTxRefund` carries a payee, which splits don't have.
 */
export interface CategoryRefundPair {
  /** Refund magnitude in integer minor units of the base currency, always positive: callers negate it. */
  minor: number;
  expenseTxId: string;
  incomeTxId: string;
  expenseTime: Date;
  incomeTime: Date;
  expenseCategoryId: string | null;
  incomeCategoryId: string | null;
  expenseInScope: boolean;
  incomeInScope: boolean;
  expenseTagIds: string[];
  incomeTagIds: string[];
}

interface TxEntry {
  amount: Money;
  refAmount: Money;
  categoryId: string | null;
  transactionType: TRANSACTION_TYPES;
  time: Date;
}

const toTxEntry = (tx: {
  amount: Money;
  refAmount: Money;
  categoryId: string | null;
  transactionType: TRANSACTION_TYPES;
  time: Date | string;
}): TxEntry => ({
  amount: tx.amount,
  refAmount: tx.refAmount,
  categoryId: tx.categoryId,
  transactionType: tx.transactionType,
  time: new Date(tx.time),
});

const groupIds = ({ links }: { links: { key: string; id: string }[] }): Map<string, string[]> => {
  const byKey = new Map<string, string[]>();
  for (const { key, id } of links) {
    const ids = byKey.get(key);
    if (ids) ids.push(id);
    else byKey.set(key, [id]);
  }
  return byKey;
};

const loadTagIdsByTxId = async ({ transactionIds }: { transactionIds: string[] }) => {
  if (!transactionIds.length) return new Map<string, string[]>();
  const links = await TransactionTags.findAll({ where: { transactionId: { [Op.in]: transactionIds } } });
  return groupIds({ links: links.map((link) => ({ key: link.transactionId, id: link.tagId })) });
};

/** A split leg carries the transaction's tags plus its own. */
const legTagIds = ({ txTagIds, splitTagIds }: { txTagIds: string[]; splitTagIds: string[] }): string[] =>
  splitTagIds.length ? [...new Set([...txTagIds, ...splitTagIds])] : txTagIds;

/**
 * Resolves every refund touching `transactions` into a pair of categories plus the magnitude and
 * each side's own date. A pair surfaces as soon as *either* of its two transactions is
 * in the passed set, so a consumer holding both sides (cash flow) always sees the pair exactly once.
 *
 * Pairs whose counterpart transaction no longer exists are dropped rather than half-applied.
 */
export const resolveRefundPairs = async ({
  transactions,
  decimals,
  includeTags = true,
}: {
  transactions: AllocatableTransaction[];
  /** Decimals of the base currency: the scale the pairs' minor units are at. */
  decimals: number;
  /** Skip TransactionTags and TransactionSplitTags lookups when the caller does not read leg tags. */
  includeTags?: boolean;
}): Promise<CategoryRefundPair[]> => {
  const txIdsWithRefunds = transactions.filter((tx) => tx.refundLinked).map((tx) => tx.id);
  if (txIdsWithRefunds.length === 0) return [];

  const refunds = await RefundTransactions.findAll({
    where: {
      [Op.or]: [{ refundTxId: { [Op.in]: txIdsWithRefunds } }, { originalTxId: { [Op.in]: txIdsWithRefunds } }],
    },
  });
  if (refunds.length === 0) return [];

  const txMap = new Map<string, TxEntry>();
  for (const tx of transactions) txMap.set(tx.id, toTxEntry(tx));
  const inScopeTxIds = new Set(txMap.keys());

  // A refund's original/refund tx can sit outside the report window (e.g. bought last month,
  // refunded this month). Pull those in so the netting can resolve them.
  const missingTxIds = new Set<string>();
  const splitIdsToFetch = new Set<string>();
  for (const refund of refunds) {
    if (refund.originalTxId && !txMap.has(refund.originalTxId)) missingTxIds.add(refund.originalTxId);
    if (!txMap.has(refund.refundTxId)) missingTxIds.add(refund.refundTxId);
    if (refund.splitId) splitIdsToFetch.add(refund.splitId);
  }

  if (missingTxIds.size > 0) {
    // A refund link and both of its transactions always belong to one user, so scoping the
    // counterpart lookup to the links' owners keeps it inside the scope the caller's rows came
    // from. Planned rows never count as a refund leg — stats read money that actually moved.
    // Balance adjustments stay in: this hydrates counterparts of links the caller already has,
    // and dropping one would leave its pair half-resolved rather than filtered.
    const missingTxs = await findTransactions({
      planned: 'exclude',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      completeness: 'all',
      where: {
        id: { [Op.in]: [...missingTxIds] },
        userId: { [Op.in]: [...new Set(refunds.map((refund) => refund.userId))] },
      },
      attributes: ['id', 'amount', 'refAmount', 'categoryId', 'transactionType', 'time'],
    });
    for (const tx of missingTxs) txMap.set(tx.id, toTxEntry(tx));
  }

  const inScopeParticipantIds = includeTags
    ? [
        ...new Set(
          refunds.flatMap((refund): string[] => (refund.originalTxId ? [refund.originalTxId, refund.refundTxId] : [])),
        ),
      ].filter((id) => inScopeTxIds.has(id))
    : [];
  const splitCategoryById = new Map<string, string | null>();
  const [targetSplits, splitTagLinks, tagIdsByTxId] = await Promise.all([
    splitIdsToFetch.size
      ? TransactionSplits.findAll({
          where: { id: { [Op.in]: [...splitIdsToFetch] } },
          attributes: ['id', 'categoryId'],
        })
      : [],
    includeTags && splitIdsToFetch.size
      ? TransactionSplitTags.findAll({ where: { splitId: { [Op.in]: [...splitIdsToFetch] } } })
      : [],
    includeTags ? loadTagIdsByTxId({ transactionIds: inScopeParticipantIds }) : new Map<string, string[]>(),
  ]);
  for (const split of targetSplits) splitCategoryById.set(split.id, split.categoryId);
  const tagIdsBySplitId = groupIds({ links: splitTagLinks.map((link) => ({ key: link.splitId, id: link.tagId })) });

  const pairs: CategoryRefundPair[] = [];
  for (const refund of refunds) {
    if (!refund.originalTxId) continue;
    const originalTx = txMap.get(refund.originalTxId);
    const refundTx = txMap.get(refund.refundTxId);
    if (!originalTx || !refundTx) continue;

    // `splitId` always points at a split of the original tx (enforced when the refund is created),
    // so the split's category stands in for the original's on whichever side the original sits.
    const splitCategoryId = refund.splitId ? splitCategoryById.get(refund.splitId) : undefined;
    const originalTxTagIds = tagIdsByTxId.get(refund.originalTxId) ?? [];
    const original = {
      txId: refund.originalTxId,
      time: originalTx.time,
      categoryId: splitCategoryId !== undefined ? splitCategoryId : originalTx.categoryId,
      inScope: inScopeTxIds.has(refund.originalTxId),
      tagIds:
        splitCategoryId !== undefined
          ? legTagIds({ txTagIds: originalTxTagIds, splitTagIds: tagIdsBySplitId.get(refund.splitId!) ?? [] })
          : originalTxTagIds,
    };
    const counterpart = {
      txId: refund.refundTxId,
      time: refundTx.time,
      categoryId: refundTx.categoryId,
      inScope: inScopeTxIds.has(refund.refundTxId),
      tagIds: tagIdsByTxId.get(refund.refundTxId) ?? [],
    };
    const [expense, income] =
      originalTx.transactionType === TRANSACTION_TYPES.expense ? [original, counterpart] : [counterpart, original];

    pairs.push({
      minor: refundShareRefAmount({ link: refund, refundTx, decimals }).toMinorUnits({ decimals }),
      expenseTxId: expense.txId,
      incomeTxId: income.txId,
      expenseTime: expense.time,
      incomeTime: income.time,
      expenseCategoryId: expense.categoryId,
      incomeCategoryId: income.categoryId,
      expenseInScope: expense.inScope,
      incomeInScope: income.inScope,
      expenseTagIds: expense.tagIds,
      incomeTagIds: income.tagIds,
    });
  }

  return pairs;
};

type RefundLeg = Omit<CategoryAllocationLeg, 'transactionType'>;

/**
 * Negative netting legs for one side of each pair, dated at that side's own tx. Out-of-scope sides,
 * legs failing `filters`, and legs whose transaction is missing from `countedTxIds` are dropped.
 */
export const refundLegs = ({
  pairs,
  side,
  filters = {},
  countedTxIds,
}: {
  pairs: CategoryRefundPair[];
  side: TRANSACTION_TYPES;
  filters?: LegFilters;
  /** Transactions that kept a base leg under `filters`; required whenever `filters` is set. */
  countedTxIds?: ReadonlySet<string>;
}): RefundLeg[] => {
  const legs: RefundLeg[] =
    side === TRANSACTION_TYPES.income
      ? pairs
          .filter((pair) => pair.incomeInScope)
          .map((pair) => ({
            transactionId: pair.incomeTxId,
            categoryId: pair.incomeCategoryId,
            minor: -pair.minor,
            time: pair.incomeTime,
            tagIds: pair.incomeTagIds,
          }))
      : pairs
          .filter((pair) => pair.expenseInScope)
          .map((pair) => ({
            transactionId: pair.expenseTxId,
            categoryId: pair.expenseCategoryId,
            minor: -pair.minor,
            time: pair.expenseTime,
            tagIds: pair.expenseTagIds,
          }));
  return legs.filter(
    (leg) => legMatchesFilters({ leg, filters }) && (!countedTxIds || countedTxIds.has(leg.transactionId)),
  );
};

/** A split as the allocation engine reads it, with its own tag ids. */
interface AllocatableSplit {
  id: string;
  categoryId: RecordId;
  amount: Money;
  refAmount: Money;
  tagIds: string[];
}

const loadSplitsByTxId = async ({
  transactionIds,
  includeTags = true,
}: {
  transactionIds: string[];
  includeTags?: boolean;
}): Promise<Map<string, AllocatableSplit[]>> => {
  const splitsByTxId = new Map<string, AllocatableSplit[]>();
  if (!transactionIds.length) return splitsByTxId;

  // Ordered so the split that absorbs the rounding residue is the same in every report.
  const splits = await TransactionSplits.findAll({
    where: { transactionId: { [Op.in]: transactionIds } },
    attributes: ['id', 'transactionId', 'categoryId', 'amount', 'refAmount'],
    order: [['id', 'ASC']],
  });
  const tagLinks =
    includeTags && splits.length
      ? await TransactionSplitTags.findAll({ where: { splitId: { [Op.in]: splits.map((split) => split.id) } } })
      : [];
  const tagIdsBySplitId = groupIds({ links: tagLinks.map((link) => ({ key: link.splitId, id: link.tagId })) });

  for (const split of splits) {
    const entry: AllocatableSplit = {
      id: split.id,
      categoryId: split.categoryId,
      amount: split.amount,
      refAmount: split.refAmount,
      tagIds: tagIdsBySplitId.get(split.id) ?? [],
    };
    const txSplits = splitsByTxId.get(split.transactionId);
    if (txSplits) txSplits.push(entry);
    else splitsByTxId.set(split.transactionId, [entry]);
  }
  return splitsByTxId;
};

/** One part of a transaction: the primary category's remainder or one split. */
interface AllocationLeg {
  categoryId: RecordId | null;
  /** Integer minor units of the base currency. */
  minor: number;
  /** In the transaction's own currency. */
  amount: Money;
  /** The transaction's tags on the primary leg; the transaction's plus the split's on a split leg. */
  tagIds: string[];
  /** The split this leg books; null on the primary leg. */
  splitId: string | null;
}

/**
 * The primary leg exists while the splits leave part of the native `amount` over; it books
 * `minor − Σ split minor`. When the splits cover `amount` exactly, that ref residue (each split's
 * `refAmount` rounds on its own) goes to the last split, so the legs add up to `minor`. Splits that
 * exceed `amount` (a loan payment narrowed to its part) count in full.
 */
export const allocateTransaction = ({
  amount,
  minor,
  categoryId,
  tagIds,
  splits,
  decimals,
}: {
  /** In the transaction's own currency. */
  amount: Money;
  /** The transaction's `refAmount` in integer minor units of the base currency at `decimals`. */
  minor: number;
  categoryId: RecordId | null;
  /** The transaction's own tags. */
  tagIds: string[];
  splits: AllocatableSplit[];
  decimals: number;
}): AllocationLeg[] => {
  if (splits.length === 0) return [{ categoryId, minor, amount, tagIds, splitId: null }];

  const splitLegs: AllocationLeg[] = splits.map((split) => ({
    categoryId: split.categoryId,
    minor: split.refAmount.toMinorUnits({ decimals }),
    amount: split.amount,
    tagIds: legTagIds({ txTagIds: tagIds, splitTagIds: split.tagIds }),
    splitId: split.id,
  }));
  const primaryAmount = amount.subtract(Money.sum(splits.map((split) => split.amount)));
  const residue = minor - splitLegs.reduce((sum, leg) => sum + leg.minor, 0);
  if (primaryAmount.isPositive()) {
    return [{ categoryId, minor: residue, amount: primaryAmount, tagIds, splitId: null }, ...splitLegs];
  }
  if (primaryAmount.isZero()) splitLegs.at(-1)!.minor += residue;
  return splitLegs;
};

/**
 * Every leg of each row. `txTags: 'split-rows'` skips the tag lookup for unsplit rows;
 * `'none'` skips both transaction and split tag lookups altogether.
 */
export const loadTransactionLegs = async ({
  rows,
  decimals,
  txTags = 'all',
}: {
  rows: { id: string; categoryId: RecordId | null; amount: Money; refAmount: Money }[];
  /** Decimals of the base currency: the scale the legs' minor units are at. */
  decimals: number;
  txTags?: 'all' | 'split-rows' | 'none';
}): Promise<Map<string, AllocationLeg[]>> => {
  const transactionIds = rows.map((row) => row.id);
  const includeTags = txTags !== 'none';
  const [splitsByTxId, allTagIds] = await Promise.all([
    loadSplitsByTxId({ transactionIds, includeTags }),
    txTags === 'all' ? loadTagIdsByTxId({ transactionIds }) : undefined,
  ]);
  const tagIdsByTxId =
    allTagIds ??
    (txTags === 'split-rows' ? await loadTagIdsByTxId({ transactionIds: [...splitsByTxId.keys()] }) : new Map());

  return new Map(
    rows.map(
      (row) =>
        [
          row.id,
          allocateTransaction({
            amount: row.amount,
            minor: row.refAmount.toMinorUnits({ decimals }),
            categoryId: row.categoryId,
            tagIds: tagIdsByTxId.get(row.id) ?? [],
            splits: splitsByTxId.get(row.id) ?? [],
            decimals,
          }),
        ] as const,
    ),
  );
};

/** `filters` drops base and refund legs that don't match on their own category and tags. */
export const computeCategoryAllocations = async ({
  transactions,
  applyRefunds,
  decimals,
  refundSide = TRANSACTION_TYPES.expense,
  filters = {},
  withTagIds = false,
}: {
  transactions: AllocatableTransaction[];
  applyRefunds: boolean;
  /** Decimals of the base currency: the scale the legs' minor units are at. */
  decimals: number;
  /** Which side of each refund pair the negative legs net against, so a refund never shows up as income. */
  refundSide?: TRANSACTION_TYPES;
  filters?: LegFilters;
  /** Every base leg carries its full tags even without a tag filter. */
  withTagIds?: boolean;
}): Promise<CategoryAllocations> => {
  if (transactions.length === 0) return { base: [], refunds: [] };

  const needsTxTags = withTagIds || Boolean(filters.tagIds?.length || filters.excludedTagIds?.length);
  const [legsByTxId, refundPairs] = await Promise.all([
    loadTransactionLegs({ rows: transactions, decimals, txTags: needsTxTags ? 'all' : 'none' }),
    applyRefunds
      ? resolveRefundPairs({ transactions, decimals, includeTags: needsTxTags })
      : Promise.resolve<CategoryRefundPair[]>([]),
  ]);

  const base: CategoryAllocationLeg[] = [];
  for (const tx of transactions) {
    const time = new Date(tx.time);
    for (const leg of legsByTxId.get(tx.id)!) {
      if (!legMatchesFilters({ leg, filters })) continue;
      base.push({
        transactionId: tx.id,
        categoryId: leg.categoryId,
        minor: leg.minor,
        time,
        transactionType: tx.transactionType,
        tagIds: leg.tagIds,
      });
    }
  }

  const refunds = refundLegs({
    pairs: refundPairs,
    side: refundSide,
    filters,
    countedTxIds: new Set(base.map((leg) => leg.transactionId)),
  }).map((leg) => ({ ...leg, transactionType: refundSide }));

  return { base, refunds };
};
