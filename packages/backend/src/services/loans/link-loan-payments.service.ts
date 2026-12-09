import {
  ACCOUNT_CATEGORIES,
  API_ERROR_CODES,
  type LoanPaymentOverpayDetails,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { roundToCurrency } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { NotFoundError, ValidationError } from '@js/errors';
import LoanDetails from '@models/loan-details.model';
import TransactionSplits from '@models/transaction-splits.model';
import { findTransactions } from '@models/transactions-query';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { withTransaction } from '@services/common/with-transaction';
import { isOnOrAfterAnchorDay } from '@services/loans/anchor-day';
import {
  assertLoanPrincipalWithinPayment,
  roundLoanInterest,
} from '@services/loans/assert-loan-principal-within-payment';
import { lockLoanAccountRow, projectLoanOverpay } from '@services/loans/project-loan-overpay';
import { assertNotInPayment } from '@services/transactions/payment-legs';
import { roundPositiveAmount } from '@services/transactions/round-positive-amount';
import { updateTransaction } from '@services/transactions/update-transaction';

interface LinkLoanPaymentsParams {
  userId: number;
  /** The loan's underlying Account id. */
  accountId: string;
  transactionIds: string[];
  /**
   * Decimal principal per transaction id, in the loan currency. Only for rows in the loan's own
   * currency; the rest of the row's amount stays spending. Rows with neither a principal nor an
   * interest pay their full amount.
   */
  principals?: Record<string, number>;
  /**
   * Decimal interest per transaction id, in the loan currency. Only for rows in the loan's own
   * currency; a row without a principal pays its amount minus the interest as principal.
   */
  interests?: Record<string, number>;
  /**
   * A batch overshooting the owed balance first fails with a confirmation-required
   * error; re-sending with this flag proceeds (FX rounding can land a few cents over).
   */
  confirmOverpay?: boolean;
}

/**
 * Bulk-link existing expense transactions to a loan as payments: each expense
 * becomes the source leg of a transfer-to-loan with a matching income leg on
 * the loan account (same path the single-transaction edit dialog uses). Unlike
 * the per-payment guard, overpay is validated once for the whole batch against
 * the row-locked balance, and is confirmable rather than a hard block.
 */
const linkLoanPaymentsImpl = async ({
  userId,
  accountId,
  transactionIds,
  principals = {},
  interests = {},
  confirmOverpay = false,
}: LinkLoanPaymentsParams) => {
  // Row-lock the loan account so concurrent payment writes serialise against
  // this batch's balance read (same invariant as `assertLoanPaymentAllowed`).
  const loanAccount = await lockLoanAccountRow({ loanAccountId: accountId, userId });
  if (!loanAccount || loanAccount.accountCategory !== ACCOUNT_CATEGORIES.loan) {
    throw new NotFoundError({ message: t({ key: 'loans.loanNotFound' }) });
  }

  const loanDetails = await LoanDetails.findOne({
    where: { accountId, userId },
    attributes: ['balanceAnchorDate'],
  });
  if (!loanDetails) {
    throw new NotFoundError({ message: t({ key: 'loans.loanNotFound' }) });
  }
  const anchorDate = loanDetails.balanceAnchorDate;
  const loanCurrencyCode = loanAccount.currencyCode;

  // Planned rows are dropped by the policy rather than validated: a plan is not
  // money that moved, so it fails the selection check below like any stale id.
  const transactions = await findTransactions({
    planned: 'exclude',
    access: { creator: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
    where: { id: transactionIds },
  });
  if (transactions.length !== new Set(transactionIds).size) {
    // Stale or tampered selection — fail the whole batch rather than silently link a subset.
    throw new ValidationError({ message: t({ key: 'loans.linkPaymentsInvalidSelection' }) });
  }
  // Matched against the stored ids so a key in another letter case is refused, never silently ignored.
  if ([...Object.keys(principals), ...Object.keys(interests)].some((id) => !transactions.some((tx) => tx.id === id))) {
    throw new ValidationError({ message: t({ key: 'loans.linkPaymentsPrincipalOutsideSelection' }) });
  }
  await assertNotInPayment({ transactionIds });

  // A loan payment is a transfer, and transfers carry no splits: linking would delete them.
  const splitCount = await TransactionSplits.count({ where: { transactionId: transactionIds } });
  if (splitCount > 0) {
    throw new ValidationError({ message: t({ key: 'loans.linkPaymentsHasSplits' }) });
  }

  // Validate eligibility and pre-compute each loan-side amount before any write,
  // so an ineligible row aborts the batch atomically.
  const plans = await Promise.all(
    transactions.map(async (tx) => {
      const isEligible =
        tx.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer &&
        tx.transactionType === TRANSACTION_TYPES.expense &&
        tx.accountId !== accountId;
      if (!isEligible) {
        throw new ValidationError({ message: t({ key: 'loans.linkPaymentsInvalidSelection' }) });
      }

      const principal = principals[tx.id];
      const interest = interests[tx.id];
      if (tx.currencyCode !== loanCurrencyCode) {
        if (principal !== undefined) {
          throw new ValidationError({ message: t({ key: 'loans.linkPaymentsPrincipalCrossCurrency' }) });
        }
        if (interest !== undefined) {
          throw new ValidationError({ message: t({ key: 'transactions.loanInterestCrossCurrency' }) });
        }
      }
      const loanInterest = await roundLoanInterest({
        interest: interest === undefined ? null : Money.fromDecimal(interest),
        userId,
        currencyCode: loanCurrencyCode,
      });
      let destinationAmount: Money;
      if (principal !== undefined || loanInterest !== null) {
        if (principal !== undefined) {
          destinationAmount = await roundPositiveAmount({
            money: Money.fromDecimal(principal),
            userId,
            currencyCode: loanCurrencyCode,
          });
        } else {
          destinationAmount = await roundToCurrency({
            money: tx.amount.subtract(loanInterest!),
            userId,
            currencyCode: loanCurrencyCode,
            mode: 'half-up',
          });
        }
        await assertLoanPrincipalWithinPayment({
          principal: destinationAmount,
          interest: loanInterest,
          paymentAmount: tx.amount,
          userId,
          currencyCode: loanCurrencyCode,
        });
      } else {
        // Loan-side (income) amount in the loan's currency, converted at the
        // payment's own date. Same-currency returns the amount unchanged.
        destinationAmount = await calculateRefAmount({
          userId,
          definitionOwnerUserId: userId,
          amount: tx.amount,
          baseCode: tx.currencyCode,
          quoteCode: loanCurrencyCode,
          date: tx.time,
        });
      }

      // Only payments dated on/after the anchor move the balance; the recompute
      // ignores earlier legs, so they're excluded from the overpay projection
      // too. The UTC calendar day matches how the SQL `DATE("time")` payment
      // filter classifies same-day legs on non-UTC servers.
      const countsTowardBalance = isOnOrAfterAnchorDay({ time: tx.time, anchorDate });

      return { txId: tx.id, destinationAmount, loanInterest, countsTowardBalance };
    }),
  );

  // Loan balances are negative (liability); income legs add toward zero. A
  // positive projection means the batch overshoots the owed amount.
  const outstanding = loanAccount.currentBalance;
  const { projectedBalance, overpaysBy } = projectLoanOverpay({
    projectedBalance: Money.sum([
      outstanding,
      ...plans.filter((plan) => plan.countsTowardBalance).map((plan) => plan.destinationAmount),
    ]),
  });
  if (overpaysBy.isPositive() && !confirmOverpay) {
    const details: LoanPaymentOverpayDetails = {
      projectedBalance: projectedBalance.toNumber(),
      maxLinkable: outstanding.abs().toNumber(),
      overpayBy: projectedBalance.toNumber(),
    };
    throw new ValidationError({
      code: API_ERROR_CODES.loanPaymentOverpayConfirmationRequired,
      message: t({ key: 'loans.linkPaymentsOverpayConfirmation' }),
      details,
    });
  }

  // Convert each expense into a transfer-to-loan. `skipLoanOverpayAssert` hands
  // overpay authority to the aggregate check above; the per-leg guard would
  // otherwise reject as each linked leg moves the balance toward zero.
  for (const plan of plans) {
    await updateTransaction({
      id: plan.txId,
      userId,
      transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      destinationAccountId: accountId,
      destinationAmount: plan.destinationAmount,
      loanInterest: plan.loanInterest,
      skipLoanOverpayAssert: true,
    });
  }

  return { linkedCount: plans.length };
};

export const linkLoanPayments = withTransaction(linkLoanPaymentsImpl);
