import { getReportBaseCurrencyPrecision } from '@common/lib/currency-precision';
import { removeUndefinedKeys } from '@js/helpers';
import { serializeNetWorthDrivers } from '@root/serializers/stats.serializer';

import { getNetWorthDrivers } from '../get-net-worth-drivers';

type NetWorthDriversParams = Omit<Parameters<typeof getNetWorthDrivers>[0], 'decimals' | 'baseCurrencyCode'>;

/** What moved net worth per period (savings, investment flows and growth), in the base currency. */
export const getNetWorthDriversReport = async (params: NetWorthDriversParams) => {
  const { code: baseCurrencyCode, decimals } = await getReportBaseCurrencyPrecision({ userId: params.userId });
  const result = await getNetWorthDrivers(removeUndefinedKeys({ ...params, decimals, baseCurrencyCode }));

  return serializeNetWorthDrivers({ result, decimals });
};
