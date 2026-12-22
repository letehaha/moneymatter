import { Money } from '@common/types/money';
import Accounts from '@models/accounts.model';
import { lockAccountRow } from '@services/accounts/lock-account-row';
import { isOnOrAfterAnchorDay } from '@services/loans/anchor-day';
import { getLoanPaymentLegs } from '@services/loans/get-loan-payment-legs';

/**
 * SELECT ... FOR UPDATE on a loan's account row within the ambient CLS
 * transaction. Concurrent payment writes would otherwise each read the same
 * pre-payment balance and jointly overpay the loan; serialising on this row is
 * what keeps a batch's balance projection consistent with what finally persists.
 * Returns `null` when no such row exists so the caller can raise its own
 * not-found error.
 */
export const lockLoanAccountRow = async ({
  loanAccountId,
  userId,
}: {
  loanAccountId: string;
  userId: number;
}): Promise<Accounts | null> => {
  return lockAccountRow({ accountId: loanAccountId, userId });
};

/**
 * Sum the loan's post-anchor payment legs in the loan's own currency — the
 * income legs dated on/after `anchorDate` that the balance recompute folds into
 * the outstanding. Used to project the balance for a re-anchor before any write.
 */
export const sumPostAnchorPaymentLegs = async ({
  loanAccountId,
  userId,
  anchorDate,
}: {
  loanAccountId: string;
  userId: number;
  /** yyyy-MM-dd inclusive boundary. */
  anchorDate: string;
}): Promise<Money> => {
  const legs = await getLoanPaymentLegs({ loanAccountId, userId });
  return Money.sum(legs.filter((leg) => isOnOrAfterAnchorDay({ time: leg.time, anchorDate })).map((leg) => leg.amount));
};

/**
 * Classify a projected loan balance against the "no credit" invariant. Loan
 * balances are negative (liability); income legs add toward zero, so a positive
 * projected balance means the payment overshoots the owed amount. The overpay
 * amount is that positive remainder (zero when the balance stays at/below zero).
 */
export const projectLoanOverpay = ({
  projectedBalance,
}: {
  projectedBalance: Money;
}): { projectedBalance: Money; overpaysBy: Money } => ({
  projectedBalance,
  overpaysBy: projectedBalance.isPositive() ? projectedBalance : Money.zero(),
});
