import type { LoanApiResponse, LoanPaymentsSummary } from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { moneyToApiDecimal } from '@common/types/money';
import type LoanDetails from '@models/loan-details.model';
import { serializeLoan, serializeLoans } from '@root/serializers/loans.serializer';
import {
  type LoanPaymentTotals,
  countSameCurrencyLoanPaymentsByAccountIds,
  getLoanPaymentTotalsByAccountIds,
} from '@services/loans/count-loan-payments.service';
import { getLoanById } from '@services/loans/get-loan-by-id.service';
import { getLoans } from '@services/loans/get-loans.service';
import { projectLoan } from '@services/loans/project-loan';

const toPaymentsSummary = async ({
  loanDetails,
  totals,
}: {
  loanDetails: LoanDetails;
  totals: LoanPaymentTotals | undefined;
}): Promise<LoanPaymentsSummary> => {
  if (!totals) return { totalPaid: 0, principalPaid: 0, interestPaid: 0, unsplitPaid: 0 };

  const { userId, currencyCode } = loanDetails.account;
  const decimals = await getCurrencyDecimals({ userId, code: currencyCode });

  return {
    totalPaid: moneyToApiDecimal(totals.totalPaid.round(decimals)),
    principalPaid: moneyToApiDecimal(totals.principalPaid.round(decimals)),
    interestPaid: moneyToApiDecimal(totals.interestPaid.round(decimals)),
    unsplitPaid: moneyToApiDecimal(totals.unsplitPaid.round(decimals)),
  };
};

/**
 * The loan as every reader sees it: the account, its loan details, the payoff projection as of
 * today and the payment count and totals. `isNew` is for a loan that was just created: it has no
 * payments, so the payment queries are skipped.
 */
export const toLoanView = async ({
  userId,
  loanDetails,
  isNew = false,
}: {
  userId: number;
  loanDetails: LoanDetails;
  isNew?: boolean;
}): Promise<LoanApiResponse> => {
  const { accountId } = loanDetails;
  const [projection, totals, sameCurrencyCounts] = await Promise.all([
    projectLoan({ loanDetails, account: loanDetails.account, today: new Date() }),
    isNew ? undefined : getLoanPaymentTotalsByAccountIds({ userId, accountIds: [accountId] }),
    isNew ? undefined : countSameCurrencyLoanPaymentsByAccountIds({ accountIds: [accountId] }),
  ]);
  const loanTotals = totals?.get(accountId);

  return serializeLoan({
    loanDetails,
    projection,
    paymentsCount: loanTotals?.count ?? 0,
    firstPaymentAt: loanTotals?.firstPaymentAt ?? null,
    sameCurrencyPaymentsCount: sameCurrencyCounts?.get(accountId) ?? 0,
    defaultCategoryPaymentsCount: loanTotals?.defaultCategoryCount ?? 0,
    paymentsSummary: await toPaymentsSummary({ loanDetails, totals: loanTotals }),
  });
};

/** One loan of the user, or a not-found error. */
export const getLoanView = async ({
  userId,
  accountId,
}: {
  userId: number;
  accountId: string;
}): Promise<LoanApiResponse> => {
  const loanDetails = await getLoanById({ userId, accountId });
  return toLoanView({ userId, loanDetails });
};

/** Every loan of the user, newest first; the payments are counted and summed in one query. */
export const getLoanViews = async ({ userId }: { userId: number }): Promise<LoanApiResponse[]> => {
  const loanRecords = await getLoans({ userId });
  const today = new Date();

  const accountIds = loanRecords.map((loanDetails) => loanDetails.accountId);
  const [paymentTotals, sameCurrencyCounts] = await Promise.all([
    getLoanPaymentTotalsByAccountIds({ userId, accountIds }),
    countSameCurrencyLoanPaymentsByAccountIds({ accountIds }),
  ]);

  const decorated = await Promise.all(
    loanRecords.map(async (loanDetails) => {
      const totals = paymentTotals.get(loanDetails.accountId);
      return {
        loanDetails,
        projection: await projectLoan({ loanDetails, account: loanDetails.account, today }),
        paymentsCount: totals?.count ?? 0,
        firstPaymentAt: totals?.firstPaymentAt ?? null,
        sameCurrencyPaymentsCount: sameCurrencyCounts.get(loanDetails.accountId) ?? 0,
        defaultCategoryPaymentsCount: totals?.defaultCategoryCount ?? 0,
        paymentsSummary: await toPaymentsSummary({ loanDetails, totals }),
      };
    }),
  );

  return serializeLoans(decorated);
};
