import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_TYPES,
  PAYMENT_TYPES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  isValueTrackedCategory,
} from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { t } from '@i18n/index';
import { NotFoundError, ValidationError } from '@js/errors';
import { getAccountById } from '@models/accounts.model';
import type Transactions from '@models/transactions.model';
import { getUserDefaultCategory } from '@models/users.model';
import Vehicles from '@models/vehicles.model';
import { withTransaction } from '@services/common/with-transaction';
import { createTransaction } from '@services/transactions/create-transaction';
import { refreshVehicleValueIfStale } from '@services/vehicles/refresh-vehicle-value.service';
import { format } from 'date-fns';

import { setAccountValueAsOf } from './set-account-value-as-of';
import { setValuationTarget } from './valuation-row';

interface AdjustAccountBalanceParams {
  userId: number;
  accountId: string;
  targetBalance: Money;
  note?: string;
  /** Effective date of the adjustment. Defaults to now when omitted — pass a past date to backdate. */
  time?: Date;
}

interface AdjustAccountBalanceResult {
  transaction: Transactions | null;
  previousBalance: Money;
  newBalance: Money;
}

/** Creates the row that shifts an account's balance by a signed `amountDelta`; `target` makes it a valuation. */
export const createBalanceAdjustmentTransaction = async ({
  userId,
  accountId,
  amountDelta,
  target,
  time,
  note,
}: {
  userId: number;
  accountId: string;
  amountDelta: Money;
  target?: Money;
  time: Date;
  note?: string;
}): Promise<Transactions> => {
  const defaultCategoryId = await getUserDefaultCategory({ id: userId });

  const [transaction] = await createTransaction({
    userId,
    accountId,
    amount: amountDelta.abs(),
    transactionType: amountDelta.isPositive() ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense,
    transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
    accountType: ACCOUNT_TYPES.system,
    paymentType: PAYMENT_TYPES.bankTransfer,
    // A valuation's note shows in the asset's value history, where the default reads as a row type.
    note: note ?? (target ? '' : t({ key: 'balanceAdjustment.defaultNote' })),
    categoryId: defaultCategoryId,
    time,
    // `transfer_out_wallet` alone can't identify adjustments — imports and
    // cross-user transfer conversions produce it too, so mark explicitly.
    externalData: target ? setValuationTarget({ externalData: null, target }) : { balanceAdjustment: true },
  });

  return transaction;
};

export const adjustAccountBalance = withTransaction(
  async ({
    userId,
    accountId,
    targetBalance: requestedTargetBalance,
    note,
    time,
  }: AdjustAccountBalanceParams): Promise<AdjustAccountBalanceResult> => {
    const account = await getAccountById({ id: accountId, userId });

    if (!account) {
      throw new NotFoundError({
        message: t({ key: 'balanceAdjustment.accountNotFound', variables: { accountId } }),
      });
    }

    // The target is what the account will hold, so it carries the account currency's decimals.
    const decimals = await getCurrencyDecimals({ userId: account.userId, code: account.currencyCode });
    const targetBalance = requestedTargetBalance.round(decimals);

    if (account.type !== ACCOUNT_TYPES.system) {
      throw new ValidationError({ message: t({ key: 'transactions.manualOnConnectedAccount' }) });
    }

    if (isValueTrackedCategory({ category: account.accountCategory })) {
      const { transaction, currentBalance } = await setAccountValueAsOf({
        userId,
        accountId,
        value: targetBalance,
        date: time ?? new Date(),
        note,
      });
      return { transaction, previousBalance: account.currentBalance, newBalance: currentBalance };
    }

    // Negative value for the car is impossible
    if (account.accountCategory === ACCOUNT_CATEGORIES.vehicle && targetBalance.isNegative()) {
      throw new ValidationError({
        message: t({ key: 'balanceAdjustment.vehicleNegativeValue' }),
      });
    }

    const previousBalance = account.currentBalance;
    const diff = targetBalance.subtract(previousBalance).round(decimals);

    if (diff.isZero()) {
      return {
        transaction: null,
        previousBalance,
        newBalance: previousBalance,
      };
    }

    const effectiveTime = time ?? new Date();

    const transaction = await createBalanceAdjustmentTransaction({
      userId,
      accountId,
      amountDelta: diff,
      time: effectiveTime,
      note,
    });

    // Vehicles aren't real accounts in the usual sense — they're an asset whose
    // value drifts down a depreciation curve. When a user manually adjusts the
    // balance, that IS an override of the model's projection, so we re-anchor
    // the depreciation curve to (targetBalance, effectiveTime). Without this,
    // the next stale-cache refresh would recompute from the original purchase
    // and silently overwrite the user's adjustment.
    let newBalance = previousBalance.add(diff);
    if (account.accountCategory === ACCOUNT_CATEGORIES.vehicle) {
      const vehicle = await Vehicles.findOne({ where: { accountId } });
      if (vehicle) {
        await vehicle.update({
          valueAnchor: targetBalance,
          valueAnchorDate: format(effectiveTime, 'yyyy-MM-dd'),
          // Null out the cache so the refresh below recomputes from the new
          // (anchor, anchorDate) instead of returning a stale cached balance.
          valueLastComputedAt: null,
        });

        // If the override is backdated, today's depreciated value is BELOW the
        // target the user typed (which was the value at `effectiveTime`).
        // Force-refresh so Account.currentBalance reflects the depreciated
        // value as of now — otherwise the page header reads stale.
        const refreshed = await refreshVehicleValueIfStale({
          vehicleId: vehicle.id,
          force: true,
        });
        newBalance = refreshed.value;
      }
    }

    return {
      transaction,
      previousBalance,
      newBalance,
    };
  },
);
