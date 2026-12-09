import type { LoanApi } from '@/api/loans';
import { outstandingAmount } from '@/common/utils/loan-outstanding-amount';

/** All amounts in base currency. `loanToValue` is a fraction; `null` when the collateral has no positive value. */
export const collateralSummary = ({
  refValue,
  loans,
}: {
  refValue: number;
  loans: Pick<LoanApi, 'refCurrentBalance'>[];
}) => {
  const owed = loans.reduce((total, loan) => total + outstandingAmount({ balance: loan.refCurrentBalance }), 0);

  return {
    owed,
    equity: refValue - owed,
    loanToValue: refValue > 0 ? owed / refValue : null,
  };
};

/**
 * The asset owner's share, in the asset's currency. Loans are summed in base currency and the
 * loan-to-value ratio carries the debt back. Without a ratio only the base-currency `refOwed` is known.
 */
export const assetEquity = ({
  value,
  refValue,
  loans,
}: {
  value: number;
  refValue: number;
  loans: Pick<LoanApi, 'refCurrentBalance'>[];
}) => {
  if (loans.length === 0) return null;
  const { owed: refOwed, loanToValue } = collateralSummary({ refValue, loans });
  if (loanToValue === null) return { refOwed, owed: null, yours: null, yoursShare: null };
  const owed = value * loanToValue;
  return { refOwed, owed, yours: value - owed, yoursShare: Math.max(0, Math.min(1, 1 - loanToValue)) };
};
