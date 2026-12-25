import { api } from '@/api/_api';
import type { RecordId, TrackSecurityBody, TrackedSecurityModel } from '@bt/shared/types';

export interface TrackedSelectionChange {
  removeIds: RecordId[];
  add: TrackSecurityBody[];
}

const base = '/investments/tracked-securities';

export const getTrackedSecurities = (): Promise<TrackedSecurityModel[]> => api.get(base);

export const trackSecurity = (body: TrackSecurityBody): Promise<TrackedSecurityModel> => api.post(base, body);

export const untrackSecurity = ({ securityId }: { securityId: RecordId }): Promise<void> =>
  api.delete(`${base}/${securityId}`);
