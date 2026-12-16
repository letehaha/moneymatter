import {
  ACCOUNT_TYPES,
  type ReconciliationActionResponse,
  RecordId,
  SUBSCRIPTION_LINK_STATUS,
  TRANSACTION_TRANSFER_NATURE,
} from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import SubscriptionPeriods from '@models/subscription-periods.model';
import SubscriptionTransactions from '@models/subscription-transactions.model';
import TrackerTransactions from '@models/tracker-transactions.model';
import TransactionGroupItems from '@models/transaction-group-items.model';
import { updateTransactions } from '@models/transactions-query';
import {
  hasSettledStatus,
  isPreBookingRow,
} from '@services/bank-data-providers/enablebanking/utils/transaction-metadata';
import { withTransaction } from '@services/common/with-transaction';
import { Op } from 'sequelize';

import { detachLinks, loadReconcilableRows, scheduleRevalueOfAccounts, softDeleteTransactions } from './helpers';

/**
 * Targets the removed rows' links move onto the survivor. Rejects with `key` when the survivor
 * already links elsewhere, or a single-valued link would receive several targets.
 */
const planOrReject = ({
  links,
  survivorId,
  single,
  key,
}: {
  links: { transactionId: RecordId; target: RecordId }[];
  survivorId: RecordId;
  single: boolean;
  key: string;
}): RecordId[] => {
  const survivorTargets = new Set(links.filter((l) => l.transactionId === survivorId).map((l) => l.target));
  const toMove = [...new Set(links.filter((l) => l.transactionId !== survivorId).map((l) => l.target))].filter(
    (target) => !survivorTargets.has(target),
  );

  if (toMove.length === 0) return [];
  if (survivorTargets.size > 0 || (single && toMove.length > 1)) {
    throw new ValidationError({ message: t({ key }) });
  }
  return toMove;
};

export const mergeTransactions = withTransaction(
  async ({
    userId,
    transactionIds,
    survivorId,
  }: {
    userId: number;
    transactionIds: RecordId[];
    survivorId: RecordId;
  }): Promise<ReconciliationActionResponse> => {
    if (!transactionIds.includes(survivorId)) {
      throw new ValidationError({ message: t({ key: 'transactions.reconciliation.survivorNotSelected' }) });
    }

    const rows = await loadReconcilableRows({ userId, transactionIds });

    if (new Set(rows.map((row) => row.accountId)).size > 1) {
      throw new ValidationError({ message: t({ key: 'transactions.reconciliation.differentAccounts' }) });
    }

    const survivor = rows.find((row) => row.id === survivorId)!;
    // Otherwise the only live copy of a bank entry would be a row the sync no longer knows.
    if (survivor.accountType === ACCOUNT_TYPES.system && rows.some((row) => row.accountType !== ACCOUNT_TYPES.system)) {
      throw new ValidationError({ message: t({ key: 'transactions.reconciliation.survivorMustBeBankRow' }) });
    }
    // Sync never upgrades a pending survivor while its soft-deleted booked twin holds the bank entry.
    if (
      isPreBookingRow({ tx: survivor }) &&
      rows.some((row) => row.id !== survivorId && hasSettledStatus({ tx: row }))
    ) {
      throw new ValidationError({ message: t({ key: 'transactions.reconciliation.survivorPending' }) });
    }

    const where = { transactionId: { [Op.in]: transactionIds } };
    const [trackerLinks, groupLinks, subscriptionLinks, periodLinks] = await Promise.all([
      TrackerTransactions.findAll({ where }),
      TransactionGroupItems.findAll({ where }),
      SubscriptionTransactions.findAll({ where: { ...where, status: SUBSCRIPTION_LINK_STATUS.active } }),
      SubscriptionPeriods.findAll({ where, attributes: ['id', 'transactionId'] }),
    ]);

    const trackersToMove = planOrReject({
      links: trackerLinks.map((l) => ({ transactionId: l.transactionId, target: l.trackerId })),
      survivorId,
      single: false,
      key: 'transactions.reconciliation.budgetConflict',
    });
    const groupsToMove = planOrReject({
      links: groupLinks.map((l) => ({ transactionId: l.transactionId, target: l.groupId })),
      survivorId,
      single: true,
      key: 'transactions.reconciliation.groupConflict',
    });
    const subscriptionsToMove = planOrReject({
      links: subscriptionLinks.map((l) => ({ transactionId: l.transactionId, target: l.subscriptionId })),
      survivorId,
      single: true,
      key: 'transactions.reconciliation.subscriptionConflict',
    });
    const periodsToMove = planOrReject({
      links: periodLinks.map((l) => ({ transactionId: l.transactionId!, target: l.id })),
      survivorId,
      single: true,
      key: 'transactions.reconciliation.subscriptionConflict',
    });

    const assetsToMove = planOrReject({
      links: rows.flatMap((row) => (row.linkedAssetId ? [{ transactionId: row.id, target: row.linkedAssetId }] : [])),
      survivorId,
      single: true,
      key: 'transactions.reconciliation.assetConflict',
    });

    if (assetsToMove.length) {
      if (survivor.transferNature !== TRANSACTION_TRANSFER_NATURE.not_transfer || survivor.paymentParentId) {
        throw new ValidationError({ message: t({ key: 'transactions.reconciliation.assetSurvivorNotAllowed' }) });
      }
      const linkedAssetId = assetsToMove[0]!;
      await survivor.update({
        linkedAssetId,
        excludeFromAssetTotals: rows.some((row) => row.linkedAssetId === linkedAssetId && row.excludeFromAssetTotals),
      });
    }
    if (trackersToMove.length) {
      await TrackerTransactions.bulkCreate(
        trackersToMove.map((trackerId) => ({
          trackerId,
          transactionId: survivorId,
          metadata: trackerLinks.find((l) => l.trackerId === trackerId)!.metadata,
        })),
      );
    }
    if (groupsToMove.length) {
      await TransactionGroupItems.create({ groupId: groupsToMove[0]!, transactionId: survivorId });
    }
    if (subscriptionsToMove.length) {
      const subscriptionId = subscriptionsToMove[0]!;
      const link = subscriptionLinks.find((l) => l.subscriptionId === subscriptionId)!;
      // The survivor may hold an `unlinked` row for this subscription; the composite PK allows only one.
      await SubscriptionTransactions.destroy({ where: { subscriptionId, transactionId: survivorId } });
      await SubscriptionTransactions.create({
        subscriptionId,
        transactionId: survivorId,
        matchSource: link.matchSource,
        matchedAt: link.matchedAt,
      });
    }
    if (periodsToMove.length) {
      // The survivor was not generated for this period, so revert must not delete it.
      await SubscriptionPeriods.update(
        { transactionId: survivorId, transactionAutoCreated: false },
        { where: { id: periodsToMove[0]! } },
      );
    }

    const removedIds = transactionIds.filter((id) => id !== survivorId);
    await detachLinks({ transactionIds: removedIds });
    await updateTransactions({
      values: { linkedAssetId: null, excludeFromAssetTotals: false },
      where: { id: { [Op.in]: removedIds } },
      planned: 'exclude',
      access: { creator: userId },
      balanceAdjustments: 'include',
    });
    await softDeleteTransactions({ userId, transactionIds: removedIds, mergedIntoId: survivorId });
    await scheduleRevalueOfAccounts({ rows });

    return { removedIds };
  },
);
