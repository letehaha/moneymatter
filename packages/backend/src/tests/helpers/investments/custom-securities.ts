import {
  type CreateCustomSecurityBody,
  type CustomSecurityModel,
  type CustomSecurityPriceInput,
  SECURITY_TYPE,
  type UpdateCustomSecurityBody,
} from '@bt/shared/types';

import { makeRequest } from '../common';

const BASE_URL = '/investments/custom-securities';

export const buildCustomSecurityPayload = (
  overrides: Partial<CreateCustomSecurityBody> = {},
): CreateCustomSecurityBody => ({
  symbol: 'FUND',
  name: 'Private Fund',
  currencyCode: 'USD',
  securityType: SECURITY_TYPE.mutual_fund,
  price: { date: '2024-01-10', price: 100 },
  ...overrides,
});

export function listCustomSecurities<R extends boolean | undefined = false>({ raw }: { raw?: R } = {}) {
  return makeRequest<CustomSecurityModel[], R>({ method: 'get', url: BASE_URL, raw });
}

export function getCustomSecurity<R extends boolean | undefined = false>({ id, raw }: { id: string; raw?: R }) {
  return makeRequest<CustomSecurityModel, R>({ method: 'get', url: `${BASE_URL}/${id}`, raw });
}

export function createCustomSecurity<R extends boolean | undefined = false>({
  payload = buildCustomSecurityPayload(),
  raw,
}: {
  payload?: CreateCustomSecurityBody;
  raw?: R;
} = {}) {
  return makeRequest<CustomSecurityModel, R>({ method: 'post', url: BASE_URL, payload, raw });
}

export function updateCustomSecurity<R extends boolean | undefined = false>({
  id,
  payload,
  raw,
}: {
  id: string;
  payload: UpdateCustomSecurityBody;
  raw?: R;
}) {
  return makeRequest<CustomSecurityModel, R>({ method: 'patch', url: `${BASE_URL}/${id}`, payload, raw });
}

export function deleteCustomSecurity({ id }: { id: string }) {
  return makeRequest({ method: 'delete', url: `${BASE_URL}/${id}` });
}

export function saveCustomSecurityPrices<R extends boolean | undefined = false>({
  id,
  prices,
  raw,
}: {
  id: string;
  prices: CustomSecurityPriceInput[];
  raw?: R;
}) {
  return makeRequest<CustomSecurityModel, R>({
    method: 'put',
    url: `${BASE_URL}/${id}/prices`,
    payload: { prices },
    raw,
  });
}

export function deleteCustomSecurityPrice<R extends boolean | undefined = false>({
  id,
  date,
  raw,
}: {
  id: string;
  date: string;
  raw?: R;
}) {
  return makeRequest<CustomSecurityModel, R>({ method: 'delete', url: `${BASE_URL}/${id}/prices/${date}`, raw });
}
