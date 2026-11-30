import type { LoanApi } from '@/api/loans';

import { outstandingAmount } from './outstanding-amount';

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
