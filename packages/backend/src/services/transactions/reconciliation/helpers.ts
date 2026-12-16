import { isLinkedTransfer, ACCOUNT_TYPES, RecordId, SUBSCRIPTION_LINK_STATUS } from '@bt/shared/types';
import { t } from '@i18n/index';
import { NotFoundError, ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';
import RefundTransactions from '@models/refund-transactions.model';
import SubscriptionPeriods from '@models/subscription-periods.model';
import SubscriptionTransactions from '@models/subscription-transactions.model';
import TrackerTransactions from '@models/tracker-transactions.model';
import TransactionGroupItems from '@models/transaction-group-items.model';
import { dissolveUndersizedGroups } from '@models/transaction-groups.model';
import { findTransactions, updateTransactions } from '@models/transactions-query';
import { reconciliationRemovedWhere } from '@models/transactions-query/deletion-where';
import type Transactions from '@models/transactions.model';
import { scheduleBalanceRevalue } from '@services/balances/revalue-balance-history.service';
import { assertNotInPayment, unlinkPaymentLegs } from '@services/transactions/payment-legs';
import { Op } from 'sequelize';

export const rejectIfAny = ({ rows, key }: { rows: Transactions[]; key: string }) => {
  if (rows.length === 0) return;
  throw new ValidationError({ message: t({ key }), details: { transactionIds: rows.map((row) => row.id) } });
};

export const loadReconcilableRows = async ({
  userId,
  transactionIds,
}: {
  userId: number;
  transactionIds: RecordId[];
}): Promise<Transactions[]> => {
  // Row lock serializes concurrent merges of the same rows; the loser re-reads them as deleted and 404s.
  const rows = await findTransactions({
    where: { id: { [Op.in]: transactionIds } },
    planned: 'include',
    access: { creator: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
    lock: true,
  });

  if (rows.length !== transactionIds.length) {
    throw new NotFoundError({ message: t({ key: 'transactions.notFound' }) });
  }

  // A manual row moves no bank balance only on a bank account; elsewhere hiding it with hooks off would.
  const bankAccountIds = new Set(
    (
      await Accounts.findAll({
        where: {
          id: { [Op.in]: [...new Set(rows.map((row) => row.accountId))] },
          type: { [Op.ne]: ACCOUNT_TYPES.system },
        },
        attributes: ['id'],
      })
    ).map((account) => account.id),
  );
  rejectIfAny({
    rows: rows.filter(
      (row) =>
        row.accountType === ACCOUNT_TYPES.system &&
        (!bankAccountIds.has(row.accountId) || row.externalData?.balanceAdjustment === true),
    ),
    key: 'transactions.reconciliation.systemNotAllowed',
  });
  rejectIfAny({ rows: rows.filter((row) => row.isPlanned), key: 'transactions.reconciliation.plannedNotAllowed' });
  rejectIfAny({
    rows: rows.filter((tx) => isLinkedTransfer({ tx })),
    key: 'transactions.reconciliation.transferNotAllowed',
  });
  // Link rows, not `refundLinked`: the flag is off while the counterpart sits in Trash.
  const refundLinks = await RefundTransactions.findAll({
    where: { [Op.or]: [{ originalTxId: { [Op.in]: transactionIds } }, { refundTxId: { [Op.in]: transactionIds } }] },
    attributes: ['originalTxId', 'refundTxId'],
  });
  const refundLinkedIds = new Set(refundLinks.flatMap((link) => [link.originalTxId, link.refundTxId]));
  rejectIfAny({
    rows: rows.filter((row) => refundLinkedIds.has(row.id)),
    key: 'transactions.reconciliation.refundNotAllowed',
  });

  return rows;
};

export const detachLinks = async ({ transactionIds }: { transactionIds: RecordId[] }) => {
  const where = { transactionId: { [Op.in]: transactionIds } };

  const groupItems = await TransactionGroupItems.findAll({ where, attributes: ['groupId'] });

  await Promise.all([
    TrackerTransactions.destroy({ where }),
    TransactionGroupItems.destroy({ where }),
    // `unlinked` markers stay so a restored row is not auto-matched back to a subscription the user unlinked.
    SubscriptionTransactions.destroy({ where: { ...where, status: SUBSCRIPTION_LINK_STATUS.active } }),
    SubscriptionPeriods.update({ transactionId: null, transactionAutoCreated: false }, { where }),
  ]);

  await dissolveUndersizedGroups({ groupIds: [...new Set(groupItems.map((item) => item.groupId))] });
};

// Hooks stay off: on a bank account no row moves the balance from the seam on, so hiding one moves none.
// A linked row leaves its payment first. Main rows holding other rows and the rows a payment
// created are rejected: hiding one with hooks off would strand the rest of its payment.
export const softDeleteTransactions = async ({
  userId,
  transactionIds,
  mergedIntoId,
}: {
  userId: number;
  transactionIds: RecordId[];
  mergedIntoId: RecordId | null;
}) => {
  await unlinkPaymentLegs({ where: { id: { [Op.in]: transactionIds } } });
  await assertNotInPayment({ transactionIds });

  return updateTransactions({
    values: { deletedAt: new Date(), mergedIntoId, ...reconciliationRemovedWhere },
    where: { id: { [Op.in]: transactionIds } },
    planned: 'exclude',
    access: { creator: userId },
    balanceAdjustments: 'include',
  });
};

/** Reconciliation writes run with hooks off, so a seam account's history before the link day is rebuilt here. */
export const scheduleRevalueOfAccounts = async ({ rows }: { rows: Pick<Transactions, 'accountId'>[] }) => {
  for (const accountId of new Set(rows.map((row) => row.accountId))) {
    await scheduleBalanceRevalue({ accountId });
  }
};
