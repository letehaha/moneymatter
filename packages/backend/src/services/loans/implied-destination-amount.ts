import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import type { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';

interface TransferLeg {
  amount: Money;
  currencyCode: string;
}

/**
 * The destination amount a base-amount edit implies when it omits destinationAmount. A
 * same-currency pair mirrors the new base amount 1:1, except a loan payment whose stored legs
 * differ (the loan leg carries only the principal), which keeps its stored destination amount.
 * Cross-currency pairs have no assumable exchange rate, so nothing can be implied and the caller
 * must state destinationAmount.
 *
 * A destination leg moved into another currency holds an amount in the old one, so only an
 * ordinary transfer ending same-currency can imply it (the base amount); any other such move
 * throws unless destinationAmount is given.
 *
 * Returns `undefined` when none can be derived: no base-amount edit, an explicit
 * destinationAmount was supplied, or the two legs use different currencies.
 */
export const deriveImpliedDestinationAmount = ({
  baseAmount,
  destinationAmount,
  baseLegCurrencyCode,
  destinationLegCurrencyCode,
  currentBaseLeg,
  currentDestinationLeg,
  transferNature,
}: {
  baseAmount: Money | undefined;
  destinationAmount: Money | undefined;
  baseLegCurrencyCode: string;
  destinationLegCurrencyCode: string;
  /** Both legs as stored before the edit. */
  currentBaseLeg: TransferLeg;
  currentDestinationLeg: TransferLeg;
  /** The pair's stored transfer nature. */
  transferNature: TRANSACTION_TRANSFER_NATURE;
}): Money | undefined => {
  if (destinationAmount !== undefined) {
    return undefined;
  }
  if (destinationLegCurrencyCode !== currentDestinationLeg.currencyCode) {
    if (
      transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan ||
      destinationLegCurrencyCode !== baseLegCurrencyCode
    ) {
      throw new ValidationError({ message: t({ key: 'transactions.destinationAmountRequiredOnCurrencyChange' }) });
    }
    return baseAmount ?? currentBaseLeg.amount;
  }
  if (baseAmount === undefined || destinationLegCurrencyCode !== baseLegCurrencyCode) {
    return undefined;
  }
  const keepsStoredPrincipal =
    transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan &&
    currentBaseLeg.currencyCode === currentDestinationLeg.currencyCode &&
    !currentBaseLeg.amount.equals(currentDestinationLeg.amount);
  return keepsStoredPrincipal ? currentDestinationLeg.amount : baseAmount;
};
