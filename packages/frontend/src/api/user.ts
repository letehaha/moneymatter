import { api } from '@/api/_api';
import {
  type AuthSessionInfo,
  type Entitlements,
  type Feature,
  type RecordId,
  type TrustedDevicesInfo,
  UserInfoResponse,
} from '@bt/shared/types';

export const loadUserData = async (): Promise<UserInfoResponse> => {
  const result = await api.get('/user');

  return result;
};

export const updateUser = async (payload: { defaultCategoryId?: RecordId }): Promise<void> => {
  await api.put('/user/update', payload);
};

export const deleteUserAccount = async (): Promise<void> => {
  await api.delete('/user/delete');
};

export const wipeUserData = async ({ acknowledgeSharing }: { acknowledgeSharing: boolean }): Promise<void> => {
  await api.post('/user/wipe-data', { acknowledgeSharing });
};

export const startFeatureTrial = ({ feature }: { feature: Feature }): Promise<Entitlements> =>
  api.post(`/user/feature-trials/${feature}`);

export const getAuthSessions = (): Promise<AuthSessionInfo[]> => api.get('/user/sessions');

export const getTrustedDevices = (): Promise<TrustedDevicesInfo> => api.get('/user/trusted-devices');

export const forgetTrustedDevices = (): Promise<void> => api.delete('/user/trusted-devices');
