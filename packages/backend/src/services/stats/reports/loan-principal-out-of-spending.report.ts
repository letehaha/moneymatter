import type { GetLoanPrincipalOutOfSpendingResponse } from '@bt/shared/types';
import { getReportBaseCurrencyDecimals } from '@common/lib/currency-precision';
import { minorUnitsToApiDecimal } from '@common/types/money';

import { getLoanPrincipalOutOfSpending } from '../get-loan-principal-out-of-spending';

export const getLoanPrincipalOutOfSpendingReport = async ({
  userId,
  from,
  to,
}: {
  userId: number;
  from: string;
  to: string;
}): Promise<GetLoanPrincipalOutOfSpendingResponse> => {
  const decimals = await getReportBaseCurrencyDecimals({ userId });
  const amountMinor = await getLoanPrincipalOutOfSpending({ userId, from, to, decimals });

  return { amount: minorUnitsToApiDecimal({ value: amountMinor, decimals }) };
};
