import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import type Transactions from '@models/transactions.model';
import { getLoanPaymentNonPrincipalParts } from '@services/loans/principal-spending';
import { resolveRefundPairs } from '@services/stats/category-allocation';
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
  timezone,
}: {
  userId: number;
  from: string;
  to: string;
  timezone?: string;
  /** Decimals of the base currency: the scale refund pairs are resolved in. */
  decimals: number;
}): Promise<StatsTransactionsResult> => {
  // `{ creator }`, not `{ accessibleTo }`: both consumers are personal surfaces — the
  // "share of savings" card, whose numerator is owner-only `PortfolioTransfers`, and the
  // net-worth drivers' savings intake. Widening this alone would move the denominator
  // without the numerator.
  const { rows } = await statsTransactions({
    access: { creator: userId },
    planned: 'exclude',
    window: { from, to, timezone },
    refunds: 'ignore',
    loanPrincipal: 'gross',
    where: {
      [Op.or]: [
        {
          transactionType: { [Op.in]: [TRANSACTION_TYPES.income, TRANSACTION_TYPES.expense] },
          transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        },
        { transactionType: TRANSACTION_TYPES.expense, transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan },
      ],
    },
    attributes: [
      'id',
      'time',
      'amount',
      'refAmount',
      'transactionType',
      'categoryId',
      'refundLinked',
      'transferNature',
    ],
  });

  const intakeRows: Transactions[] = [];
  const loanPaymentRows: Transactions[] = [];
  for (const row of rows) {
    if (row.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan) loanPaymentRows.push(row);
    else intakeRows.push(row);
  }

  // Pairs resolve over the intake rows only: a loan payment never nets a refund here,
  // and handing it to the resolver would mark its side of a pair in scope.
  const [refundPairs, nonPrincipal] = await Promise.all([
    resolveRefundPairs({ transactions: intakeRows, decimals, includeTags: false }),
    getLoanPaymentNonPrincipalParts({ ids: loanPaymentRows.map((row) => row.id), decimals, scope: 'all' }),
  ]);
  const interestRows = loanPaymentRows.filter((row) => {
    const part = nonPrincipal.get(row.id);
    if (part === undefined || part.refAmount.isZero()) return false;
    row.refAmount = part.refAmount;
    return true;
  });

  return { rows: [...intakeRows, ...interestRows], refundPairs };
};
