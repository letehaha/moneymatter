import { type LegFilters, hasLegFilters } from '@bt/shared/transactions/leg-filters';
import { BLANK_FILTER_VALUE } from '@bt/shared/types';
import { getReportBaseCurrencyDecimals } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import Accounts from '@models/accounts.model';
import TrackerTransactions, {
  type TrackerTransactionMetadata,
  isRuleLinkMetadata,
} from '@models/tracker-transactions.model';
import Trackers from '@models/trackers.model';
import * as Transactions from '@models/transactions.model';
import Users from '@models/users.model';
import { expandCategoryIdsWithDescendants } from '@services/categories/category-hierarchy';
import { getAccessibleCategoryMap } from '@services/categories/get-accessible-category-map.service';
import { attachLoanSpending } from '@services/loans/principal-spending';
import { getAccessibleAccountIdsForUser } from '@services/sharing/auth/get-accessible-account-ids.service';
import { getAccessibleTrackerIdsForUser } from '@services/sharing/auth/get-accessible-tracker-ids.service';
import { spendingTotalFilters } from '@services/stats/stats-transactions';
import { attachTransferTargets } from '@services/transactions/attach-transfer-targets';
import { getMatchedShares } from '@services/transactions/matched-legs';
import { attachPaymentParts } from '@services/transactions/payment-legs';
import { attachRefundedAmounts } from '@services/tx-refunds/attach-refunded-amounts';
import { Op } from 'sequelize';

type FindWithFiltersParams = Parameters<typeof Transactions.findWithFilters>[0];

/** The page size the list endpoint falls back to when the client asks for no specific one. */
const DEFAULT_PAGE_SIZE = 20;

/** This service owns the policy axes: it resolves the caller's visible rows itself
 * (`access: 'pre-scoped'`), speaks the HTTP pagination vocabulary (`from`/`limit`), and
 * translates the endpoint's `isPlanned` / `excludeBalanceAdjustments` query params. */
type GetTransactionsParams = Omit<
  FindWithFiltersParams,
  'access' | 'planned' | 'completeness' | 'balanceAdjustments' | 'excludedAccounts' | 'fullShape' | 'where'
> & {
  userId: number;
  from?: number;
  limit?: number;
  /** Absent = real rows + the caller's own plans; `true` = only the caller's plans; `false` = real rows only. */
  isPlanned?: boolean;
  excludeBalanceAdjustments?: boolean;
  includeRefundedAmount?: boolean;
  includeTransferTarget?: boolean;
  /** Only rows the per-category spending and income totals count, each with its own amount. */
  statsOnly?: boolean;
};

/** Internal snapshot of the user who attached a tx to a shared tracker. `null` for
 *  owner-attached rows and for non-tracker-scoped fetches. The public-facing shape is
 *  declared on `TransactionModel.addedBy` in `@bt/shared/types`. */
interface TransactionAddedBy {
  id: number;
  username: string;
  avatar: string | null;
}

/**
 * User-facing list of transactions visible to the caller.
 *
 * Visibility scope (PRD F8 + F14): the caller's owned accounts plus accounts shared
 * with them via accepted shares. Creator id (`transaction.userId`) is intentionally not
 * filtered on, so transactions an owner created on a shared account are visible to the
 * recipient too.
 *
 * If the caller passes `accountIds`, we intersect against the accessible set: accounts
 * not in scope are silently dropped (keeping behaviour identical to the previous
 * userId-scoped query for inaccessible accounts — empty result, not 403).
 *
 * If the caller passes `trackerIds`, visibility is widened: tracker-share grants per-
 * tracker visibility independent of which underlying account a tx lives in. A `read`+
 * recipient on a shared tracker sees every tx attached to that tracker, including
 * owner-attached rows on accounts the recipient doesn't otherwise have access to.
 * When both `trackerIds` and `accountIds` are provided, both filters apply (intersect).
 *
 * Recipient-attached rows on a shared tracker carry an `addedBy` user snapshot so the
 * UI can label them ("Added by @bob"). Owner-attached rows leave `addedBy` undefined.
 *
 * Internal callers that should remain owner-scoped (csv-import, tag-reminders, trackers
 * stats, etc.) call `Transactions.findWithFilters` directly with `access: { creator }`.
 */
export const getTransactions = async (params: GetTransactionsParams) => {
  const {
    userId,
    accountIds,
    trackerIds,
    excludedCategoryIds,
    from,
    limit,
    isPlanned,
    excludeBalanceAdjustments,
    includeRefundedAmount,
    includeTransferTarget,
    statsOnly,
    isRaw = false,
    ...rest
  } = params;

  // Only the asset's owner sees its list, even where the linked rows sit on a shared account.
  if (rest.linkedAssetId && !(await Accounts.count({ where: { id: rest.linkedAssetId, userId } }))) return [];

  // Tracker-share path: when the caller asks for transactions in specific trackers, we
  // scope visibility through tracker-share (in addition to any account-share lookup,
  // not instead of it). Inaccessible tracker ids are silently dropped — same shape as
  // the inaccessible-account behaviour above, so the response is "empty" rather than
  // "403" when the caller filters to something they can't see.
  // The blank pseudo-id ("in no tracker") must stay account-scoped: letting it widen
  // visibility would expose other users' unassigned rows.
  const hasBlankTracker = trackerIds?.includes(BLANK_FILTER_VALUE) ?? false;
  const requestedTrackerIds = trackerIds?.filter((id) => id !== BLANK_FILTER_VALUE);
  let scopedTrackerIds: string[] | undefined;
  let trackerGrantsVisibility = false;
  if (requestedTrackerIds && requestedTrackerIds.length > 0) {
    const accessibleTrackers = await getAccessibleTrackerIdsForUser({ userId });
    const accessibleSet = new Set(accessibleTrackers);
    scopedTrackerIds = requestedTrackerIds.filter((id) => accessibleSet.has(id));
    if (scopedTrackerIds.length === 0 && !hasBlankTracker) return [];
    trackerGrantsVisibility = !hasBlankTracker && scopedTrackerIds.length > 0;
  }
  if (hasBlankTracker) scopedTrackerIds = [BLANK_FILTER_VALUE, ...(scopedTrackerIds ?? [])];

  // Account-share path: if trackers grant visibility we skip the account filter (tracker
  // membership is the source of truth for what's in the tracker). If the caller passed
  // `accountIds` we still intersect with their accessible-account set so an explicit
  // account filter is honoured.
  const accessibleAccounts = await getAccessibleAccountIdsForUser({ userId });
  let scopedAccountIds: string[] | undefined;
  if (accountIds && accountIds.length > 0) {
    const accessibleSet = new Set(accessibleAccounts);
    scopedAccountIds = accountIds.filter((id) => accessibleSet.has(id));
    if (scopedAccountIds.length === 0) return [];
  } else if (!trackerGrantsVisibility) {
    // With tracker visibility it stays undefined: no account filter, full tracker visibility.
    if (!accessibleAccounts.length) return [];
    scopedAccountIds = accessibleAccounts;
  }

  // Without an account filter the list shows one row per payment; an account view needs
  // each account's own row of a multi-account payment. Stats count every such row on its own.
  const collapsePayments = !accountIds?.length && !statsOnly;

  // Expanding excluded categories to descendants keeps newly added subcategories hidden
  // under an excluded parent even when the caller only stored the parent id.
  let expandedExcludedCategoryIds = excludedCategoryIds;
  if (excludedCategoryIds?.length) {
    const { categories, byId } = await getAccessibleCategoryMap({ userId });
    expandedExcludedCategoryIds = expandCategoryIdsWithDescendants({
      categoryIds: excludedCategoryIds,
      categories,
      byId,
    });
  }

  // `isPlanned: true` means "only the plans I authored": creator scope is what reproduces
  // that, on top of the account/tracker ids resolved above.
  const rows = await Transactions.findWithFilters({
    ...rest,
    excludedCategoryIds: expandedExcludedCategoryIds,
    accountIds: scopedAccountIds,
    trackerIds: scopedTrackerIds,
    planned: isPlanned === undefined ? { visibleTo: userId } : isPlanned ? 'only' : 'exclude',
    access: isPlanned === true ? { creator: userId } : 'pre-scoped',
    // A non-finite limit is the callers' "fetch everything" sentinel and must not
    // reach Sequelize as a literal page limit.
    completeness: Number.isFinite(limit ?? DEFAULT_PAGE_SIZE)
      ? { page: { offset: from ?? 0, limit: limit ?? DEFAULT_PAGE_SIZE } }
      : 'all',
    // The raw ledger view: this list shows balance-adjustment rows unless the client asks
    // to hide them, so it opts out of the boundary's exclude-by-default.
    balanceAdjustments: excludeBalanceAdjustments ? 'exclude' : 'include',
    ...(statsOnly && spendingTotalFilters({ decimals: await getReportBaseCurrencyDecimals({ userId }) })),
    excludePaymentLegsWithMainIn: collapsePayments ? accessibleAccounts : undefined,
    fullShape: !isRaw,
    isRaw,
  });
  const transactions = await attachPaymentParts({
    transactions: rows,
    collapsed: collapsePayments,
    accessibleAccountIds: accessibleAccounts,
  });
  if (includeRefundedAmount) await attachRefundedAmounts({ transactions });
  if (includeTransferTarget) {
    await Promise.all([attachTransferTargets({ transactions, userId }), attachLoanSpending({ transactions, userId })]);
  }
  if (!isRaw) await attachMatchedShares({ transactions, userId, filters: rest });

  if (!transactions.length || !trackerGrantsVisibility) return transactions;

  // Tracker-scoped fetch — enrich each row with `addedBy` so the UI can label recipient
  // contributions. Owner-attached rows leave `metadata` null in the junction, so they
  // get `addedBy = null` here and the chip stays hidden client-side.
  //
  // Write-access (`canEdit`) is deliberately NOT computed in this bulk path. It would
  // pay extra share-query work on every list response to cover the ~1/1000 case where
  // a row is visible via a tracker share but the caller can't write to its parent
  // account. Instead, the FE checks edit access lazily on dialog open via
  // GET /transactions/:id (which surfaces `canEdit` for free from the already-resolved
  // access result) when the parent account isn't in its local `accountsRecord`.
  return attachAddedByMetadata({ transactions, trackerIds: scopedTrackerIds! });
};

const attachMatchedShares = async ({
  transactions,
  userId,
  filters,
}: {
  transactions: Transactions.default[];
  userId: number;
  filters: LegFilters;
}) => {
  // Skips the base-currency lookup on unfiltered lists, where there are no shares to scale.
  const decimals = hasLegFilters({ filters }) ? await getReportBaseCurrencyDecimals({ userId }) : 0;
  const shares = await getMatchedShares({ rows: transactions.filter((tx) => tx.splits?.length), filters, decimals });

  for (const tx of transactions) {
    const share = shares.get(tx.id);
    Object.assign(tx, {
      matchedAmount: share?.amount ?? null,
      matchedRefAmount: share ? Money.fromMinorUnits({ value: share.refMinor, decimals }) : null,
    });
  }
};

const attachAddedByMetadata = async <T extends { id: string }>({
  transactions,
  trackerIds,
}: {
  transactions: T[];
  trackerIds: string[];
}): Promise<(T & { addedBy?: TransactionAddedBy | null; addedByRule?: boolean })[]> => {
  const txIds = transactions.map((tx) => tx.id);

  // Pull the junction rows for every (tracker, tx) pair in scope so we can derive both
  // the recipient who attached the row (from `metadata.addedByUserId`) AND, when the
  // row was attached by the owner, the tracker owner's userId (via the tracker). The
  // frontend filters the chip by "viewer ≠ attacher", so we surface the attacher on
  // EVERY row, not just the recipient-attached ones — without that, a recipient
  // viewing an owner-attached row wouldn't know who put it in the tracker.
  const [junctionRows, trackerRows] = await Promise.all([
    TrackerTransactions.findAll({
      where: {
        trackerId: { [Op.in]: trackerIds },
        transactionId: { [Op.in]: txIds },
      },
      attributes: ['transactionId', 'trackerId', 'metadata'],
      raw: true,
    }) as unknown as Promise<
      Array<{ transactionId: string; trackerId: string; metadata: TrackerTransactionMetadata | null }>
    >,
    Trackers.findAll({
      where: { id: { [Op.in]: trackerIds } },
      attributes: ['id', 'userId'],
      raw: true,
    }) as unknown as Promise<Array<{ id: string; userId: number }>>,
  ]);

  const trackerOwnerByTrackerId = new Map<string, number>(trackerRows.map((b) => [b.id, b.userId]));

  // For each tx, pick a single attacher userId: the recipient who stamped metadata if
  // present, else the owner of the tracker this row is in. A tx can be attached to
  // multiple trackers in theory, but our tracker-scoped fetch already constrains the
  // junction lookup; in that case the first row wins, which is fine — the chip is
  // about "who put this in this tracker context".
  const attacherUserIdByTx = new Map<string, number>();
  const ruleAddedTxIds = new Set<string>();
  for (const row of junctionRows) {
    if (attacherUserIdByTx.has(row.transactionId)) continue;
    if (isRuleLinkMetadata({ metadata: row.metadata })) ruleAddedTxIds.add(row.transactionId);
    const recipientId = row.metadata?.addedByUserId;
    if (typeof recipientId === 'number') {
      attacherUserIdByTx.set(row.transactionId, recipientId);
    } else {
      const ownerId = trackerOwnerByTrackerId.get(row.trackerId);
      if (typeof ownerId === 'number') attacherUserIdByTx.set(row.transactionId, ownerId);
    }
  }

  if (!attacherUserIdByTx.size) {
    return transactions.map((tx) => Object.assign(tx, { addedBy: null, addedByRule: ruleAddedTxIds.has(tx.id) }));
  }

  const uniqueUserIds = Array.from(new Set(attacherUserIdByTx.values()));
  const users = (await Users.findAll({
    where: { id: { [Op.in]: uniqueUserIds } },
    attributes: ['id', 'username', 'avatar'],
    raw: true,
  })) as unknown as Array<{ id: number; username: string; avatar: string | null }>;
  const userById = new Map(users.map((u) => [u.id, u]));

  return transactions.map((tx) => {
    const uid = attacherUserIdByTx.get(tx.id);
    const addedByRule = ruleAddedTxIds.has(tx.id);
    if (uid === undefined) return Object.assign(tx, { addedBy: null, addedByRule });
    const user = userById.get(uid);
    return Object.assign(tx, {
      addedBy: user ? { id: user.id, username: user.username, avatar: user.avatar } : null,
      addedByRule,
    });
  });
};
