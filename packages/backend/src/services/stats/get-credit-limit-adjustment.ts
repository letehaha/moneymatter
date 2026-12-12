import {
  ACCOUNT_TYPES,
  type MinorUnits,
  NON_CASH_ACCOUNT_CATEGORIES,
  type RecordId,
  asMinorUnits,
  isDebtStyleAccount,
} from '@bt/shared/types';
import Accounts from '@models/accounts.model';
import { getAccessibleAccountIdsForUser } from '@services/sharing/auth/get-accessible-account-ids.service';
import { Op } from 'sequelize';

import { AccountScope } from './get-balance-history';

const DEBT_STYLE_ACCOUNT_TYPES = Object.values(ACCOUNT_TYPES).filter((accountType) =>
  isDebtStyleAccount({ accountType }),
);

/**
 * Base-currency credit limit (minor units at `decimals`) per account, for the accounts named by
 * `accountScope` that have a credit limit and are not excluded from stats.
 * `accountScope` must match the scope of the balance read being adjusted: a limit
 * subtracted from a balance that never included that account is a wrong number.
 * Only cash categories are netted against a limit, the same accounts the cash
 * balance reads include. Debt-style accounts never net their limit.
 */
export const getCreditLimitMinorByAccount = async ({
  userId,
  accountScope,
  decimals,
}: {
  userId: number;
  accountScope: AccountScope;
  /** Decimals of the base currency: the scale of the returned minor units. */
  decimals: number;
}): Promise<Map<RecordId, MinorUnits>> => {
  const scopeWhere =
    accountScope === 'accessible' ? { id: { [Op.in]: await getAccessibleAccountIdsForUser({ userId }) } } : { userId };

  const accounts = await Accounts.findAll({
    where: {
      ...scopeWhere,
      excludeFromStats: false,
      creditLimit: { [Op.gt]: 0 },
      accountCategory: { [Op.notIn]: NON_CASH_ACCOUNT_CATEGORIES },
      type: { [Op.notIn]: DEBT_STYLE_ACCOUNT_TYPES },
    },
    attributes: ['id', 'refCreditLimit'],
  });

  return new Map(accounts.map((account) => [account.id, account.refCreditLimit.toMinorUnits({ decimals })]));
};

/** Sum of `getCreditLimitMinorByAccount`, for reads that adjust one aggregate balance. */
export const getCreditLimitAdjustment = async ({
  userId,
  accountScope,
  decimals,
}: {
  userId: number;
  accountScope: AccountScope;
  decimals: number;
}): Promise<MinorUnits> => {
  const limits = await getCreditLimitMinorByAccount({ userId, accountScope, decimals });
  return asMinorUnits([...limits.values()].reduce((sum, minor) => sum + minor, 0));
};
