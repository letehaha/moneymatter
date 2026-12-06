import type { LoanBalanceHistoryPoint } from '@bt/shared/types';

import { outstandingAmount } from './outstanding-amount';
import { computeMonthlyInterestMinor } from './payoff-schedule';

/**
 * Principal part of a payment: the planned payment minus one month's interest
 * on `outstanding`, capped at `amount` and at `outstanding`. Null without a
 * planned payment or a valid APR, or when nothing is left for the principal.
 */
export const estimateLoanPrincipal = ({
  outstanding,
  amount,
  plannedPayment,
  interestRate,
  decimals,
}: {
  /** Positive outstanding debt, decimal. */
  outstanding: number;
  amount: number;
  plannedPayment: number | null;
  /** APR as percent. */
  interestRate: number;
  /** Decimals of the loan currency. */
  decimals: number;
}): number | null => {
  if (plannedPayment == null || !(interestRate >= 0)) return null;
  const minorPerUnit = 10 ** decimals;
  const interestMinor = computeMonthlyInterestMinor({
    balanceMinor: Math.round(outstanding * minorPerUnit),
    interestRate,
  });
  const estimateMinor = Math.min(
    Math.round(plannedPayment * minorPerUnit) - interestMinor,
    Math.round(amount * minorPerUnit),
    Math.round(outstanding * minorPerUnit),
  );
  return estimateMinor > 0 ? estimateMinor / minorPerUnit : null;
};

export interface LinkPrincipalRow {
  id: string;
  /** UTC yyyy-MM-dd day of the payment. */
  date: string;
  amount: number;
  /** Value the user entered; null when empty. */
  principal: number | null;
}

/**
 * Principal estimates for payments being linked, keyed by row id. Rows run
 * oldest first: each one's outstanding is the loan's balance on its day minus
 * the principals of earlier rows. Rows before the balance-as-of date get none.
 * Without a planned payment, each estimate is the row's full amount.
 * With `applyEstimates`, every estimate counts as entered for the rows after it.
 */
export const estimateLinkPrincipals = ({
  rows,
  balanceHistory,
  balanceAnchorDate,
  plannedPayment,
  interestRate,
  decimals,
  applyEstimates = false,
}: {
  rows: LinkPrincipalRow[];
  balanceHistory: LoanBalanceHistoryPoint[];
  balanceAnchorDate: string;
  plannedPayment: number | null;
  interestRate: number;
  decimals: number;
  applyEstimates?: boolean;
}): Record<string, number> => {
  const estimates: Record<string, number> = {};
  if (plannedPayment == null) {
    for (const row of rows) if (row.date >= balanceAnchorDate) estimates[row.id] = row.amount;
    return estimates;
  }
  if (!(interestRate >= 0) || balanceHistory.length === 0) return estimates;

  const history = [...balanceHistory].sort((a, b) => a.date.localeCompare(b.date));
  let earlierPrincipals = 0;

  for (const row of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    if (row.date < balanceAnchorDate) continue;
    const point = history.findLast((p) => p.date <= row.date) ?? history[0]!;
    const outstanding = Math.max(0, outstandingAmount({ balance: point.amount }) - earlierPrincipals);
    const estimate = estimateLoanPrincipal({ outstanding, amount: row.amount, plannedPayment, interestRate, decimals });
    if (estimate != null) estimates[row.id] = estimate;
    earlierPrincipals += (applyEstimates ? (estimate ?? row.principal) : row.principal) ?? 0;
  }

  return estimates;
};
