import type { LoanBalanceHistoryPoint } from '@bt/shared/types';

import { outstandingAmount } from './loan-outstanding-amount';
import { computeMonthlyInterestMinor } from './loan-payoff-schedule';

/**
 * Principal part of a payment: the planned payment minus one month's interest
 * on `outstanding`, plus anything paid above the plan (an overpayment), capped
 * at `amount` and at `outstanding`. Null without a planned payment or a valid
 * APR, or when nothing is left for the principal.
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
  const amountMinor = Math.round(amount * minorPerUnit);
  const estimateMinor = Math.min(
    Math.max(Math.round(plannedPayment * minorPerUnit), amountMinor) - interestMinor,
    amountMinor,
    Math.round(outstanding * minorPerUnit),
  );
  return estimateMinor > 0 ? estimateMinor / minorPerUnit : null;
};

/**
 * Interest part of a payment: one month's interest on `outstanding`, capped at what the payment
 * leaves above its principal; 0 on a 0% loan. Null with an invalid APR or when nothing is left
 * above the principal.
 */
export const estimateLoanInterest = ({
  outstanding,
  amount,
  principal,
  interestRate,
  decimals,
}: {
  /** Positive outstanding debt, decimal. */
  outstanding: number;
  amount: number;
  principal: number;
  /** APR as percent. */
  interestRate: number;
  /** Decimals of the loan currency. */
  decimals: number;
}): number | null => {
  if (!(interestRate >= 0)) return null;
  const minorPerUnit = 10 ** decimals;
  const roomMinor = Math.round(amount * minorPerUnit) - Math.round(principal * minorPerUnit);
  if (roomMinor <= 0) return null;
  const interestMinor = computeMonthlyInterestMinor({
    balanceMinor: Math.round(outstanding * minorPerUnit),
    interestRate,
  });
  return Math.min(interestMinor, roomMinor) / minorPerUnit;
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

/**
 * Interest estimates for payments being linked, keyed by row id, for rows with a principal on or
 * after the balance-as-of date. Each row's outstanding is the loan's balance on its day minus the
 * principals of earlier rows.
 */
export const estimateLinkInterests = ({
  rows,
  balanceHistory,
  balanceAnchorDate,
  interestRate,
  decimals,
}: {
  rows: LinkPrincipalRow[];
  balanceHistory: LoanBalanceHistoryPoint[];
  balanceAnchorDate: string;
  interestRate: number;
  decimals: number;
}): Record<string, number> => {
  const estimates: Record<string, number> = {};
  if (balanceHistory.length === 0) return estimates;

  const history = [...balanceHistory].sort((a, b) => a.date.localeCompare(b.date));
  let earlierPrincipals = 0;

  for (const row of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    if (row.date < balanceAnchorDate || row.principal == null) continue;
    const point = history.findLast((p) => p.date <= row.date) ?? history[0]!;
    const outstanding = Math.max(0, outstandingAmount({ balance: point.amount }) - earlierPrincipals);
    const estimate = estimateLoanInterest({
      outstanding,
      amount: row.amount,
      principal: row.principal,
      interestRate,
      decimals,
    });
    if (estimate != null) estimates[row.id] = estimate;
    earlierPrincipals += row.principal;
  }

  return estimates;
};
