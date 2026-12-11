import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { getLoanPaymentNonPrincipalParts } from '@services/loans/principal-spending';
import { StatsTransactionsResult, statsTransactions } from '@services/stats/stats-transactions';
import { Op } from 'sequelize';

/**
 * Real income and expense transactions that make up the "savings intake": every transfer
 * leg is out (including the balance adjustments that carry an income/expense type but move
 * no real money), accounts flagged `excludeFromStats` are left out, and refund pairs come back
 * resolved so both sides of a refund can be netted.
 *
 * A loan payment's principal moves cash into an equal liability drop, so it is not savings
 * intake; the rest (interest, fees) is an expense here whatever its `countPrincipalAsSpending`.
 * Only same-currency payments are included: a cross-currency one has no known principal.
 *
 * Shared by the net-worth-drivers and investment-contributions reports so both read
 * the exact same transaction set. `refAmount` keeps its Money getter (no `raw`), so
 * callers convert it to minor units at `decimals`.
 */
export const fetchSavingsTransactions = async ({
  userId,
  from,
  to,
  decimals,
}: {
  userId: number;
  from: string;
  to: string;
  /** Decimals of the base currency: the scale refund pairs are resolved in. */
  decimals: number;
}): Promise<StatsTransactionsResult> => {
  const attributes = ['id', 'time', 'amount', 'refAmount', 'transactionType', 'categoryId', 'refundLinked'];
  // `{ creator }`, not `{ accessibleTo }`: both consumers are personal surfaces — the
  // "share of savings" card, whose numerator is owner-only `PortfolioTransfers`, and the
  // net-worth drivers' savings intake. Widening this alone would move the denominator
  // without the numerator.
  const scope = { access: { creator: userId }, planned: 'exclude', window: { from, to } } as const;

  const [intake, loanPayments] = await Promise.all([
    statsTransactions({
      ...scope,
      refunds: 'net',
      includeRefundTags: false,
      decimals,
      loanPrincipal: 'gross',
      where: {
        transactionType: { [Op.in]: [TRANSACTION_TYPES.income, TRANSACTION_TYPES.expense] },
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      },
      attributes,
    }),
    statsTransactions({
      ...scope,
      refunds: 'ignore',
      loanPrincipal: 'gross',
      where: {
        transactionType: TRANSACTION_TYPES.expense,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      },
      attributes,
    }),
  ]);

  const nonPrincipal = await getLoanPaymentNonPrincipalParts({
    ids: loanPayments.rows.map((row) => row.id),
    decimals,
    scope: 'all',
  });
  const interestRows = loanPayments.rows.filter((row) => {
    const part = nonPrincipal.get(row.id);
    if (part === undefined || part.refAmount.isZero()) return false;
    row.refAmount = part.refAmount;
    return true;
  });

  return { rows: [...intake.rows, ...interestRows], refundPairs: intake.refundPairs };
};
