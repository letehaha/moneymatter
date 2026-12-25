import type { TrackSecurityBody } from '@bt/shared/types';
import type * as trackedSecuritiesService from '@services/investments/tracked-securities/tracked-securities.service';

import { makeRequest } from '../common';

type Result<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;

const url = '/investments/tracked-securities';

export function getTrackedSecurities<R extends boolean | undefined = false>({ raw }: { raw?: R } = {}) {
  return makeRequest<Result<typeof trackedSecuritiesService.listTrackedSecurities>, R>({ method: 'get', url, raw });
}

export function trackSecurity<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload: TrackSecurityBody | Record<string, unknown>;
  raw?: R;
}) {
  return makeRequest<Result<typeof trackedSecuritiesService.trackSecurity>, R>({ method: 'post', url, payload, raw });
}

export function untrackSecurity({ securityId }: { securityId: string }) {
  return makeRequest({ method: 'delete', url: `${url}/${securityId}` });
}
