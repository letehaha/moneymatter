import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import type Transactions from '@models/transactions.model';

export const isBalanceAdjustmentRow = ({ transaction }: { transaction: Transactions }) =>
  transaction.externalData?.balanceAdjustment === true &&
  transaction.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet;

/** The value a valuation row pins its account to, or `null` for any other row. */
export const getValuationTarget = ({ transaction }: { transaction: Transactions }): Money | null => {
  const target = transaction.externalData?.balanceAdjustmentTarget;

  return typeof target === 'number' && isBalanceAdjustmentRow({ transaction }) ? Money.fromDecimal(target) : null;
};

export const setValuationTarget = ({
  externalData,
  target,
}: {
  externalData: Transactions['externalData'] | null | undefined;
  target: Money;
}): Transactions['externalData'] => ({ ...externalData, balanceAdjustmentTarget: target.toNumber() });

/** Turns a valuation back into a fixed adjustment; its amount stays. */
export const clearValuationTarget = async ({ transaction }: { transaction: Transactions }) => {
  const externalData = { ...transaction.externalData };
  delete externalData.balanceAdjustmentTarget;
  transaction.externalData = externalData;
  await transaction.save({ hooks: false });
};

export const assertNotValuation = ({ transaction }: { transaction: Transactions }) => {
  if (getValuationTarget({ transaction })) {
    throw new ValidationError({ message: t({ key: 'transactions.linkValuationNotAllowed' }) });
  }
};
