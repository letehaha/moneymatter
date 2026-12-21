import { api } from '@/api/_api';
import type { BalanceForecastResponse, LowBalanceForecastEntry, RecordId } from '@bt/shared/types';

export const loadBalanceForecast = ({
  accountIds,
  from,
  to,
}: {
  /** Empty = all cash accounts. */
  accountIds: RecordId[];
  /** `yyyy-MM-dd`, inclusive. */
  from: string;
  to: string;
}): Promise<BalanceForecastResponse> =>
  api.get('/calendar/balance-forecast', {
    from,
    to,
    ...(accountIds.length > 0 ? { accountIds: accountIds.join(',') } : {}),
  });

export const loadLowBalanceForecast = (): Promise<LowBalanceForecastEntry[]> =>
  api.get('/accounts/low-balance-forecast');
