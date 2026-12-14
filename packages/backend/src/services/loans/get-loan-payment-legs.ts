import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { findTransactions } from '@models/transactions-query';
import type Transactions from '@models/transactions.model';

/**
 * Every payment leg of a loan: the real (never planned) `transfer_to_loan` income
 * legs on the loan account, pre- and post-anchor alike. Callers split them by
 * `isOnOrAfterAnchorDay`.
 *
 * Single home for this query so the balance recompute, the history endpoint and
 * the correction overpay guard can never drift on which legs count.
 */
export const getLoanPaymentLegs = async ({
  loanAccountId,
  userId,
}: {
  loanAccountId: string;
  userId: number;
}): Promise<Transactions[]> =>
  findTransactions({
    planned: 'exclude',
    access: { creator: userId },
    transfers: { natures: [TRANSACTION_TRANSFER_NATURE.transfer_to_loan] },
    // An adjustment-flagged leg still moved the loan balance, so it belongs in the sum.
    balanceAdjustments: 'include',
    completeness: 'all',
    where: {
      accountId: loanAccountId,
      // A loan account only ever holds the income legs of its payments; pinning
      // the type keeps a stray non-income leg from flipping the sign of the sum.
      transactionType: TRANSACTION_TYPES.income,
    },
  });
