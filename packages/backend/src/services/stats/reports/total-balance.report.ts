import { getReportBaseCurrencyDecimals } from '@common/lib/currency-precision';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { serializeTotalBalance } from '@root/serializers/stats.serializer';
import { getUserSettings } from '@services/user-settings/get-user-settings';
import { isValid } from 'date-fns';

import { getTotalBalance } from '../get-total-balance';

/** Total balance on `date` in the base currency, net of credit limits when the user setting is on. */
export const getTotalBalanceReport = async ({
  userId,
  date,
  timezone,
}: {
  userId: number;
  date: string;
  timezone?: string;
}) => {
  if (!isValid(new Date(date))) {
    throw new ValidationError({ message: t({ key: 'validation.dateInvalid' }) });
  }

  const [settings, decimals] = await Promise.all([
    getUserSettings({ userId }),
    getReportBaseCurrencyDecimals({ userId }),
  ]);

  const totalBalance = await getTotalBalance({
    userId,
    date,
    includeCreditLimit: settings.includeCreditLimitInStats,
    decimals,
    timezone,
  });

  return serializeTotalBalance({ totalMinor: totalBalance, decimals });
};
