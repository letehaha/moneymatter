import { AuthSessionInfo, type RecordId, type TrustedDevicesInfo, UserInfoResponse } from '@bt/shared/types';
import { authPool } from '@config/auth';

import { makeRequest } from './common';

/**
 * `GET /user` returns the authenticated user's row enriched with `email` and
 * `isAdmin`. Tests use it to read server-derived defaults (e.g.
 * `defaultCategoryId`) instead of assuming what the seed produced.
 */
export async function getUserInfo<R extends boolean | undefined = undefined>({
  raw,
  headers,
}: { raw?: R; headers?: Record<string, string> } = {}) {
  return makeRequest<UserInfoResponse, R>({
    method: 'get',
    url: '/user',
    raw,
    headers,
  });
}

export const getUserDefaultCategoryId = async () => (await getUserInfo({ raw: true })).defaultCategoryId;

export async function updateUser<R extends boolean | undefined = undefined>({
  payload,
  raw,
}: {
  payload: { username?: string; firstName?: string; defaultCategoryId?: RecordId };
  raw?: R;
}) {
  return makeRequest<UserInfoResponse, R>({
    method: 'put',
    url: '/user/update',
    payload,
    raw,
  });
}

/** `GET /user/sessions`: the signed-in user's active login sessions. */
export async function listAuthSessions<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<AuthSessionInfo[], R>({
    method: 'get',
    url: '/user/sessions',
    raw,
  });
}

/**
 * Insert a `ba_session` row. The suite's default user already owns one (`test-session-token`);
 * `createdAt` defaults to now and `expiresAt` to a day ahead, like a fresh sign-in.
 */
export async function createTestAuthSession({
  token,
  userId = 'test-user-id',
  createdAt = new Date(),
  expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000),
  userAgent = 'test-agent',
}: {
  token: string;
  userId?: string;
  createdAt?: Date;
  expiresAt?: Date;
  userAgent?: string;
}) {
  await authPool.query(
    `INSERT INTO ba_session (id, "userId", token, "expiresAt", "ipAddress", "userAgent", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, '127.0.0.1', $5, $6, $6)`,
    [`${token}-id`, userId, token, expiresAt, userAgent, createdAt],
  );
}

/** Insert a `ba_user` row with no app user, to own rows the signed-in user must not see. */
export async function createTestAuthUser({ id }: { id: string }) {
  await authPool.query(
    `INSERT INTO ba_user (id, name, email, "emailVerified", "createdAt", "updatedAt")
     VALUES ($1, 'Other', $2, true, NOW(), NOW())`,
    [id, `${id}@test.local`],
  );
}

/** `GET /user/trusted-devices`: how many browsers skip the two-factor code. */
export async function countTrustedDevices<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<TrustedDevicesInfo, R>({ method: 'get', url: '/user/trusted-devices', raw });
}

/** `DELETE /user/trusted-devices`: every browser is asked for a code again. */
export async function forgetTrustedDevices<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<void, R>({ method: 'delete', url: '/user/trusted-devices', raw });
}

/** Insert a `ba_verification` row. `identifier` defaults to the shape better-auth gives a trusted browser. */
export async function createTestVerification({
  id,
  identifier = `trust-device-${id}`,
  userId = 'test-user-id',
  expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000),
}: {
  id: string;
  identifier?: string;
  userId?: string;
  expiresAt?: Date;
}) {
  await authPool.query(
    `INSERT INTO ba_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, NOW(), NOW())`,
    [id, identifier, userId, expiresAt],
  );
}
