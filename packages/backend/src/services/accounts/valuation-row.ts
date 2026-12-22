import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import type Transactions from '@models/transactions.model';

const isBalanceAdjustmentRow = ({ transaction }: { transaction: Transactions }) =>
  transaction.externalData?.balanceAdjustment === true &&
  transaction.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet;

/** The value a valuation row pins its account to, or `null` for any other row. */
export const getValuationTarget = ({ transaction }: { transaction: Transactions }): Money | null => {
  const target = transaction.externalData?.balanceAdjustmentTarget;

  return typeof target === 'number' && isBalanceAdjustmentRow({ transaction }) ? Money.fromDecimal(target) : null;
};

/** `isPurchase` marks the row as the purchase valuation; any other set clears the mark. */
export const setValuationTarget = ({
  externalData,
  target,
  isPurchase = false,
}: {
  externalData: Transactions['externalData'] | null | undefined;
  target: Money;
  isPurchase?: boolean;
}): Transactions['externalData'] => {
  const { purchaseValuation: _, ...rest } = externalData ?? {};
  return {
    ...rest,
    balanceAdjustment: true,
    balanceAdjustmentTarget: target.toNumber(),
    ...(isPurchase && { purchaseValuation: true }),
  };
};

export const isPurchaseValuation = ({ transaction }: { transaction: Transactions }) =>
  transaction.externalData?.purchaseValuation === true;

export const assertNotValuation = ({ transaction }: { transaction: Transactions }) => {
  if (getValuationTarget({ transaction })) {
    throw new ValidationError({ message: t({ key: 'transactions.linkValuationNotAllowed' }) });
  }
};
