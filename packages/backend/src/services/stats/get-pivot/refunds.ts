import { TRANSACTION_TYPES } from '@bt/shared/types';
import RefundTransactions from '@models/refund-transactions.model';
import { findTransactions } from '@models/transactions-query';
import { refundShareRefAmount } from '@services/tx-refunds/refund-share';
import { Op } from 'sequelize';

/** A refund resolved for the payee dimension. */
interface WholeTxRefund {
  /** The transaction on the requested side. */
  transactionId: string;
  /** Payee of the pair's leg on the requested side; null if unassigned. */
  payeeId: string | null;
  /** Refund magnitude in integer minor units of the base currency; callers subtract it. */
  refundMinor: number;
  /** Date of the leg on the requested side, so the reduction lands in that leg's own bucket. */
  time: Date;
}

/**
 * Resolves refunds for the payee dimension, which — unlike categories and tags — carries no
 * per-split value. Each refund is attributed to the payee of its leg on `side`
 * (the report's measure), so it cancels the same rows that leg filled, mirroring the category
 * netting's `refundSide`. Only refunds whose leg on `side` is among `transactions` are returned:
 * a leg outside the report filled no row.
 *
 * The original + refund txs are loaded fresh (some sit outside the report window) with only the
 * attributes the caller's dimension needs.
 *
 * The category resolvers (`resolveRefundPairs`, `fetchTrackerRefundPairs`) can't stand in here:
 * they resolve a refund down to the split it targeted, and splits carry no payee.
 */
export const resolveWholeTxRefunds = async ({
  transactions,
  side,
  decimals,
}: {
  transactions: { id: string; refundLinked: boolean }[];
  side: TRANSACTION_TYPES;
  /** Decimals of the base currency: the scale the refund magnitudes are at. */
  decimals: number;
}): Promise<WholeTxRefund[]> => {
  const txIdsWithRefunds = transactions.filter((tx) => tx.refundLinked).map((tx) => tx.id);
  if (txIdsWithRefunds.length === 0) return [];
  const inScopeTxIds = new Set(transactions.map((tx) => tx.id));

  const refunds = await RefundTransactions.findAll({
    where: {
      [Op.or]: [{ refundTxId: { [Op.in]: txIdsWithRefunds } }, { originalTxId: { [Op.in]: txIdsWithRefunds } }],
    },
  });
  if (refunds.length === 0) return [];

  const neededTxIds = new Set<string>();
  for (const refund of refunds) {
    if (refund.originalTxId) neededTxIds.add(refund.originalTxId);
    neededTxIds.add(refund.refundTxId);
  }

  // A refund link and both of its transactions always belong to one user, so scoping the lookup to
  // the links' owners keeps it inside the scope the caller's rows came from. Planned rows never
  // count as a refund leg — stats read money that actually moved.
  const txs = await findTransactions({
    planned: 'exclude',
    access: 'unscoped-internal',
    balanceAdjustments: 'include',
    completeness: 'all',
    where: {
      id: { [Op.in]: [...neededTxIds] },
      userId: { [Op.in]: [...new Set(refunds.map((refund) => refund.userId))] },
    },
    attributes: ['id', 'amount', 'refAmount', 'transactionType', 'payeeId', 'time'],
  });
  const byId = new Map(txs.map((tx) => [tx.id, tx]));

  const result: WholeTxRefund[] = [];
  for (const refund of refunds) {
    if (!refund.originalTxId) continue;
    const baseTx = byId.get(refund.originalTxId);
    const refundTx = byId.get(refund.refundTxId);
    if (!baseTx || !refundTx) continue;

    const sideTx = baseTx.transactionType === side ? baseTx : refundTx;
    if (!inScopeTxIds.has(sideTx.id)) continue;
    result.push({
      transactionId: sideTx.id,
      payeeId: sideTx.payeeId,
      refundMinor: refundShareRefAmount({ link: refund, refundTx, decimals }).toMinorUnits({ decimals }),
      time: new Date(sideTx.time),
    });
  }

  return result;
};
