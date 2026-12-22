import { api } from '@/api/_api';
import type {
  CreateCustomSecurityBody,
  CustomSecurityModel,
  CustomSecurityPriceInput,
  UpdateCustomSecurityBody,
} from '@bt/shared/types/investments';

export const getCustomSecurities = async (): Promise<CustomSecurityModel[]> =>
  api.get('/investments/custom-securities');

export const createCustomSecurity = async (payload: CreateCustomSecurityBody): Promise<CustomSecurityModel> =>
  api.post('/investments/custom-securities', payload);

export const updateCustomSecurity = async ({
  id,
  ...payload
}: UpdateCustomSecurityBody & { id: string }): Promise<CustomSecurityModel> =>
  api.patch(`/investments/custom-securities/${id}`, payload);

export const deleteCustomSecurity = async ({ id }: { id: string }): Promise<void> =>
  api.delete(`/investments/custom-securities/${id}`);

/** Adds the prices, replacing the ones already stored for the same dates. */
export const saveCustomSecurityPrices = async ({
  id,
  prices,
}: {
  id: string;
  prices: CustomSecurityPriceInput[];
}): Promise<CustomSecurityModel> => api.put(`/investments/custom-securities/${id}/prices`, { prices });

export const deleteCustomSecurityPrice = async ({
  id,
  date,
}: {
  id: string;
  date: string;
}): Promise<CustomSecurityModel> => api.delete(`/investments/custom-securities/${id}/prices/${date}`);
