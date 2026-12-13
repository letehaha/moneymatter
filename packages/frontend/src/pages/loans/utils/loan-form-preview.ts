import { computeMonthlyInterestMinor } from '@/common/utils/loan-payoff-schedule';

/** Share of the borrowed amount already repaid, 0–100. Null when either amount is missing. */
export const computePaidOffPercent = ({
  principal,
  balance,
}: {
  principal: number | null;
  balance: number | null;
}): number | null => {
  if (principal === null || balance === null || principal <= 0 || balance < 0) return null;
  return Math.min(100, Math.max(0, ((principal - balance) * 100) / principal));
};

/**
 * How one payment splits between interest (this month's accrual) and principal. With a fixed
 * principal the payment is that principal (capped at the balance) plus the month's interest.
 */
export const computePaymentSplit = ({
  balance,
  interestRate,
  payment,
  fixedPrincipal = null,
  decimals,
}: {
  balance: number;
  interestRate: number;
  payment: number;
  fixedPrincipal?: number | null;
  decimals: number;
}): { interest: number; principal: number } => {
  const minorPerUnit = 10 ** decimals;
  const balanceMinor = Math.round(balance * minorPerUnit);
  const monthInterestMinor = computeMonthlyInterestMinor({ balanceMinor, interestRate });
  if (fixedPrincipal != null) {
    return {
      interest: monthInterestMinor / minorPerUnit,
      principal: Math.min(Math.round(fixedPrincipal * minorPerUnit), balanceMinor) / minorPerUnit,
    };
  }
  const paymentMinor = Math.round(payment * minorPerUnit);
  const interestMinor = Math.min(paymentMinor, monthInterestMinor);
  return { interest: interestMinor / minorPerUnit, principal: (paymentMinor - interestMinor) / minorPerUnit };
};
