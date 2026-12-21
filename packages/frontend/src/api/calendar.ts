import { api } from '@/api/_api';
import type {
  BalanceForecastResponse,
  CalendarEventsResponse,
  LowBalanceForecastEntry,
  RecordId,
} from '@bt/shared/types';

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

/** `from` and `to` are `yyyy-MM-dd`, inclusive. */
export const loadCalendarEvents = ({ from, to }: { from: string; to: string }): Promise<CalendarEventsResponse> =>
  api.get('/calendar/events', { from, to });
