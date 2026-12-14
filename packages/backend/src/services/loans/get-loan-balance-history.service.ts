import type { LoanBalanceHistoryPoint } from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { getLoanById } from '@services/loans/get-loan-by-id.service';
import { getLoanPaymentLegs } from '@services/loans/get-loan-payment-legs';
import { replayLoanHistory } from '@services/loans/replay-loan-outstanding';

/**
 * Outstanding-balance series of a loan in its native currency, built by
 * `replayLoanHistory` off the anchor snapshot (`Accounts.initialBalance`, stored
 * negative per the liability convention). Mirrors the Balances-history rebuild in
 * `recompute-loan-balance.service` but sums nominal `amount` instead of `refAmount`: the
 * Balances table stores base-currency figures, which cannot be plotted on a
 * loan-currency axis for foreign-currency loans.
 *
 * Throws NotFoundError when the loan doesn't exist, belongs to another user,
 * or the account isn't a loan (non-loan accounts have no LoanDetails sidecar).
 */
export const getLoanBalanceHistory = async ({
  userId,
  accountId,
}: {
  userId: number;
  accountId: string;
}): Promise<LoanBalanceHistoryPoint[]> => {
  const loanDetails = await getLoanById({ userId, accountId });
  const account = loanDetails.account;
  if (!account) {
    throw new Error('getLoanBalanceHistory: loanDetails.account is missing — include Accounts in the query');
  }

  const legs = await getLoanPaymentLegs({ loanAccountId: accountId, userId });

  const decimals = await getCurrencyDecimals({ userId, code: account.currencyCode });
  const series = replayLoanHistory({
    legs,
    anchorDate: loanDetails.balanceAnchorDate,
    startDate: loanDetails.startDate,
    openingBalance: account.initialBalance,
    decimals,
    pickAmount: ({ leg }) => leg.amount,
  });

  return series.map((point) => ({ date: point.date, amount: point.balance.toNumber() }));
};
