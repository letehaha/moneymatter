import {
  ACCOUNT_STATUSES,
  LOW_BALANCE_FORECAST_HORIZON_DAYS,
  type LowBalanceForecastEntry,
  isLowBalanceAccountCategory,
} from '@bt/shared/types';
import { minorUnitsToApiDecimal } from '@common/types/money';
import { toZonedDateString } from '@common/utils/date';
import Accounts from '@models/accounts.model';
import { addUtcDays } from '@services/budget-plans/date-ranges';

import { findFirstNegativeDay } from './forecast-engine';
import { loadForecastInputs } from './forecast-inputs';

/** For each active low-balance account without a credit limit that is not negative today, the first day its balance is forecast below zero. */
export const getLowBalanceForecast = async ({
  userId,
  timezone,
}: {
  userId: number;
  timezone: string;
}): Promise<LowBalanceForecastEntry[]> => {
  const accounts = (await Accounts.findAll({ where: { userId, status: ACCOUNT_STATUSES.active } })).filter(
    (account) =>
      isLowBalanceAccountCategory({ category: account.accountCategory }) && !account.creditLimit.isPositive(),
  );
  const today = toZonedDateString({ date: new Date(), timezone });
  const until = addUtcDays({ date: today, days: LOW_BALANCE_FORECAST_HORIZON_DAYS });
  const inputs = await loadForecastInputs({ userId, accounts, from: today, to: until, today, timezone });

  return inputs
    .flatMap(({ account, decimals, anchor, posted, pending }): LowBalanceForecastEntry[] => {
      const crossing = findFirstNegativeDay({ anchor, today, until, posted, pending });
      if (!crossing) return [];
      return [
        {
          accountId: account.id,
          date: crossing.day,
          balance: minorUnitsToApiDecimal({ value: crossing.balance, decimals }),
          currencyCode: account.currencyCode,
          causedBy: {
            ...crossing.cause.cause,
            amount: minorUnitsToApiDecimal({ value: crossing.cause.minor, decimals }),
          },
        },
      ];
    })
    .toSorted((a, b) => a.date.localeCompare(b.date) || a.accountId.localeCompare(b.accountId));
};
