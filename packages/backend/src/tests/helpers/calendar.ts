import type { getBalanceForecast as apiGetBalanceForecast } from '@services/calendar/balance-forecast.service';
import type { getCalendarEvents as apiGetCalendarEvents } from '@services/calendar/calendar-events.service';
import type { getLowBalanceForecast as apiGetLowBalanceForecast } from '@services/calendar/low-balance-forecast.service';

import { makeRequest } from './common';

export async function getBalanceForecast<R extends boolean | undefined = undefined>({
  from,
  to,
  accountIds,
  raw,
}: {
  from: string;
  to: string;
  accountIds?: string[];
  raw?: R;
}) {
  const query: Record<string, string> = { from, to };
  if (accountIds?.length) query.accountIds = accountIds.join(',');

  return makeRequest<Awaited<ReturnType<typeof apiGetBalanceForecast>>, R>({
    method: 'get',
    url: '/calendar/balance-forecast',
    payload: query,
    raw,
  });
}

export async function getLowBalanceForecast<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<Awaited<ReturnType<typeof apiGetLowBalanceForecast>>, R>({
    method: 'get',
    url: '/accounts/low-balance-forecast',
    raw,
  });
}

export async function getCalendarEvents<R extends boolean | undefined = undefined>({
  from,
  to,
  raw,
}: {
  from: string;
  to: string;
  raw?: R;
}) {
  return makeRequest<Awaited<ReturnType<typeof apiGetCalendarEvents>>, R>({
    method: 'get',
    url: '/calendar/events',
    payload: { from, to },
    raw,
  });
}
