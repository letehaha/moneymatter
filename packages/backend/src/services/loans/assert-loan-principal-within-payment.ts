import { roundToCurrency } from '@common/lib/currency-precision';
import type { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';

/**
 * On a same-currency loan payment the loan leg is the principal and the rest of the cash leg
 * stays spending (interest, escrow), so the principal must be positive and can never exceed the
 * payment.
 */
export const assertLoanPrincipalWithinPayment = async ({
  principal,
  paymentAmount,
  userId,
  currencyCode,
}: {
  /** Already rounded to the currency's decimals. */
  principal: Money;
  paymentAmount: Money;
  /** Owner of the loan account, whose definition of the currency rounds the payment. */
  userId: number;
  currencyCode: string;
}): Promise<void> => {
  if (!principal.isPositive()) {
    throw new ValidationError({
      message: t({ key: 'transactions.amountBelowSmallestUnit', variables: { code: currencyCode } }),
    });
  }
  const payment = await roundToCurrency({ money: paymentAmount, userId, currencyCode, mode: 'half-up' });
  if (principal.greaterThan(payment)) {
    throw new ValidationError({ message: t({ key: 'transactions.loanPrincipalExceedsPayment' }) });
  }
};
