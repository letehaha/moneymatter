import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { getLoanPaymentNonPrincipalParts } from '@services/loans/principal-spending';
import { statsTransactions } from '@services/stats/stats-transactions';

/**
 * Principal the spending reports leave out over the window, in base-currency minor units: full
 * minus spending part of every loan payment with `countPrincipalAsSpending` false, on the same
 * rows and scope `getExpensesHistory` reads, so the two add up to the full payments.
 */
export const getLoanPrincipalOutOfSpending = async ({
  userId,
  from,
  to,
  decimals,
}: {
  userId: number;
  from: string;
  to: string;
  /** Decimals of the base currency. */
  decimals: number;
}): Promise<number> => {
  const { rows } = await statsTransactions({
    access: { accessibleTo: userId },
    planned: { visibleTo: userId },
    refunds: 'ignore',
    loanPrincipal: 'gross',
    window: { from, to },
    where: {
      transactionType: TRANSACTION_TYPES.expense,
      transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
    },
    attributes: ['id', 'refAmount'],
  });

  const spendingParts = await getLoanPaymentNonPrincipalParts({
    ids: rows.map((row) => row.id),
    decimals,
    scope: 'principal-excluded',
  });

  return rows.reduce((total, row) => {
    const spending = spendingParts.get(row.id);
    if (spending === undefined) return total;
    return total + row.refAmount.toMinorUnits({ decimals }) - spending.refAmount.toMinorUnits({ decimals });
  }, 0);
};
