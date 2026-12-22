import { roundToCurrency } from '@common/lib/currency-precision';
import type { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';

/**
 * On a same-currency loan payment the loan leg is the principal and the rest of the cash leg
 * stays spending (interest, escrow). The payment must be positive; the principal may be zero
 * (an interest-only payment) but, with the interest, can never exceed the payment.
 */
export const assertLoanPrincipalWithinPayment = async ({
  principal,
  interest,
  paymentAmount,
  userId,
  currencyCode,
}: {
  /** Already rounded to the currency's decimals. */
  principal: Money;
  /** Already rounded to the currency's decimals. */
  interest?: Money | null;
  paymentAmount: Money;
  /** Owner of the loan account, whose definition of the currency rounds the payment. */
  userId: number;
  currencyCode: string;
}): Promise<void> => {
  const payment = await roundToCurrency({ money: paymentAmount, userId, currencyCode, mode: 'half-up' });
  if (!payment.isPositive()) {
    throw new ValidationError({
      message: t({ key: 'transactions.amountBelowSmallestUnit', variables: { code: currencyCode } }),
    });
  }
  if (principal.greaterThan(payment)) {
    throw new ValidationError({ message: t({ key: 'transactions.loanPrincipalExceedsPayment' }) });
  }
  if (interest != null && principal.add(interest).greaterThan(payment)) {
    throw new ValidationError({ message: t({ key: 'transactions.loanInterestExceedsPayment' }) });
  }
};

/** Rounds an entered interest half-up at the loan currency, by the loan owner's definition. */
export const roundLoanInterest = async ({
  interest,
  userId,
  currencyCode,
}: {
  interest: Money | null;
  userId: number;
  currencyCode: string;
}): Promise<Money | null> =>
  interest === null ? null : roundToCurrency({ money: interest, userId, currencyCode, mode: 'half-up' });
