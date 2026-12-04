import { type AssetLinkedTotalsResponse, TRANSACTION_TYPES, getLoanCollateralKind } from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { minorUnitsToApiDecimal } from '@common/types/money';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import Accounts from '@models/accounts.model';
import { findTransactions } from '@models/transactions-query';
import type Transactions from '@models/transactions.model';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { Op } from 'sequelize';

export const getAssetLinkedTotals = async ({
  userId,
  accountId,
  from,
  to,
}: {
  userId: number;
  accountId: string;
  /** ISO datetimes, both inclusive; an absent bound is open. */
  from?: string;
  to?: string;
}): Promise<AssetLinkedTotalsResponse> => {
  const account = await Accounts.findOne({
    where: { id: accountId, userId },
    attributes: ['currencyCode', 'accountCategory'],
  });
  if (!account || !getLoanCollateralKind({ category: account.accountCategory })) {
    throw new NotFoundError({ message: t({ key: 'accounts.accountNotFound' }) });
  }

  const { currencyCode } = account;
  const decimals = await getCurrencyDecimals({ userId, code: currencyCode });

  // Share recipients can author rows on the owner's accounts that the owner then links.
  const rows = await findTransactions({
    where: {
      linkedAssetId: accountId,
      ...((from || to) && {
        time: { ...(from && { [Op.gte]: new Date(from) }), ...(to && { [Op.lte]: new Date(to) }) },
      }),
    },
    planned: 'exclude',
    access: { accountOwner: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
    attributes: [
      'transactionType',
      'amount',
      'refAmount',
      'currencyCode',
      'refCurrencyCode',
      'time',
      'excludeFromAssetTotals',
    ],
  });

  const toMinorUnits = async ({ row }: { row: Transactions }) => {
    if (row.currencyCode === currencyCode) return row.amount.toMinorUnits({ decimals });
    if (row.refCurrencyCode === currencyCode) return row.refAmount.toMinorUnits({ decimals });

    const converted = await calculateRefAmount({
      userId,
      // Every row sits on an account `userId` owns.
      definitionOwnerUserId: userId,
      amount: row.amount,
      baseCode: row.currencyCode,
      quoteCode: currencyCode,
      date: row.time,
    });
    return converted.toMinorUnits({ decimals });
  };

  let moneyIn = 0;
  let moneyOut = 0;
  const notCounted = { count: 0, amount: 0 };

  for (const row of rows) {
    const value = await toMinorUnits({ row });
    const isIncome = row.transactionType === TRANSACTION_TYPES.income;

    if (row.excludeFromAssetTotals) {
      notCounted.count += 1;
      notCounted.amount += isIncome ? value : -value;
    } else if (isIncome) {
      moneyIn += value;
    } else {
      moneyOut -= value;
    }
  }

  const toApi = (value: number) => minorUnitsToApiDecimal({ value, decimals });

  return {
    currencyCode,
    moneyIn: toApi(moneyIn),
    moneyOut: toApi(moneyOut),
    net: toApi(moneyIn + moneyOut),
    notCounted: { count: notCounted.count, amount: toApi(notCounted.amount) },
  };
};
