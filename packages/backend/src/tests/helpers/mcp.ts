import type { GetMcpToolsetsResponse } from '@bt/shared/types';
import { authPool } from '@config/auth';
import { app } from '@root/app';
import { API_PREFIX } from '@root/config';
import { ConnectedApp } from '@services/mcp/connected-apps';
import * as helpers from '@tests/helpers';
import { CustomResponse } from '@tests/helpers';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';

export async function getOAuthClientInfo({
  clientId,
}: {
  clientId?: string;
}): Promise<CustomResponse<{ name: string | null }>> {
  const url = clientId
    ? `/auth/oauth2/client-info?client_id=${encodeURIComponent(clientId)}`
    : '/auth/oauth2/client-info';

  const result = await helpers.makeRequest({
    method: 'get',
    url,
    raw: false,
  });

  return result;
}

// Bypasses makeRequest so no session cookie is attached, as with a real MCP client.
export async function registerOAuthClient({
  body,
  headers = {},
}: {
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}) {
  return request(app).post(`${API_PREFIX}/auth/oauth2/register`).set(headers).send(body);
}

export async function getConnectedApps({ raw }: { raw?: false }): Promise<CustomResponse<ConnectedApp[]>>;
export async function getConnectedApps({ raw }: { raw?: true }): Promise<ConnectedApp[]>;
export async function getConnectedApps({
  raw = true,
}: {
  raw?: boolean;
} = {}): Promise<CustomResponse<ConnectedApp[]> | ConnectedApp[]> {
  const result = await helpers.makeRequest({
    method: 'get',
    url: '/user/settings/mcp/connected-apps',
    raw,
  });

  return result;
}

export async function getMcpToolsets({ raw }: { raw?: false }): Promise<CustomResponse<GetMcpToolsetsResponse>>;
export async function getMcpToolsets({ raw }: { raw?: true }): Promise<GetMcpToolsetsResponse>;
export async function getMcpToolsets({
  raw = true,
}: {
  raw?: boolean;
} = {}): Promise<CustomResponse<GetMcpToolsetsResponse> | GetMcpToolsetsResponse> {
  return helpers.makeRequest({
    method: 'get',
    url: '/user/settings/mcp/toolsets',
    raw,
  });
}

export async function revokeConnectedApp({
  clientId,
  raw,
}: {
  clientId: string;
  raw?: false;
}): Promise<CustomResponse<{ success: boolean }>>;
export async function revokeConnectedApp({
  clientId,
  raw,
}: {
  clientId: string;
  raw?: true;
}): Promise<{ success: boolean }>;
export async function revokeConnectedApp({
  clientId,
  raw = true,
}: {
  clientId: string;
  raw?: boolean;
}): Promise<CustomResponse<{ success: boolean }> | { success: boolean }> {
  const result = await helpers.makeRequest({
    method: 'delete',
    url: `/user/settings/mcp/connected-apps/${clientId}`,
    raw,
  });

  return result;
}

// ── Test OAuth data helpers ──────────────────────────────────────────────

const TEST_AUTH_USER_ID = 'test-user-id';

interface TestOAuthClientData {
  id: string;
  clientId: string;
  name: string;
  redirectUris: string;
  scopes: string;
}

/**
 * Insert a test OAuth client into `ba_oauth_client`.
 * Returns the inserted row data for use in subsequent helpers.
 */
export async function createTestOAuthClient({
  id = 'test-internal-client-id',
  clientId = 'test-public-client-id',
  name = 'Test MCP App',
  redirectUris = 'https://example.com/callback',
  scopes = '["finance:read","profile:read"]',
  disabled = false,
}: Partial<TestOAuthClientData> & { disabled?: boolean } = {}): Promise<TestOAuthClientData> {
  await authPool.query(
    `INSERT INTO "ba_oauth_client" (id, "clientId", name, "redirectUris", scopes, disabled, "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING`,
    [id, clientId, name, redirectUris, scopes, disabled],
  );

  return { id, clientId, name, redirectUris, scopes };
}

/**
 * Insert a test OAuth consent record into `ba_oauth_consent`.
 * Note: `clientId` here stores the **public clientId** (from `ba_oauth_client.clientId`).
 */
export async function createTestOAuthConsent({
  id = 'test-consent-id',
  clientId = 'test-public-client-id',
  userId = TEST_AUTH_USER_ID,
  scopes = '["finance:read","profile:read"]',
}: {
  id?: string;
  clientId?: string;
  userId?: string;
  scopes?: string;
} = {}): Promise<void> {
  await authPool.query(
    `INSERT INTO "ba_oauth_consent" (id, "clientId", "userId", scopes, "createdAt", "updatedAt")
     VALUES ($1, $2, $3, $4, NOW(), NOW())
     ON CONFLICT DO NOTHING`,
    [id, clientId, userId, scopes],
  );
}

/**
 * Insert a test OAuth access token into `ba_oauth_access_token`.
 * Note: `clientId` here stores the **public clientId** (from `ba_oauth_client.clientId`),
 * matching what better-auth's oauth-provider writes on token issue.
 */
export async function createTestOAuthAccessToken({
  id = 'test-access-token-id',
  token = 'test-access-token-value',
  clientId = 'test-public-client-id',
  userId = TEST_AUTH_USER_ID,
  scopes = '["finance:read","profile:read"]',
  sessionId = null,
}: {
  id?: string;
  token?: string;
  clientId?: string;
  userId?: string;
  scopes?: string;
  sessionId?: string | null;
} = {}): Promise<void> {
  await authPool.query(
    `INSERT INTO "ba_oauth_access_token" (id, token, "clientId", "userId", scopes, "sessionId", "expiresAt", "createdAt")
     VALUES ($1, $2, $3, $4, $5, $6, NOW() + INTERVAL '1 day', NOW())
     ON CONFLICT DO NOTHING`,
    [id, token, clientId, userId, scopes, sessionId],
  );
}

/**
 * Issue a bearer token the `/mcp` route accepts: the auth DB stores the SHA-256
 * (base64url) hash, the caller sends the raw value.
 */
export async function createTestMcpBearerToken({
  scopes,
  sessionId,
}: {
  scopes: string[];
  sessionId?: string;
}): Promise<string> {
  const token = randomUUID();
  await createTestOAuthAccessToken({
    id: `test-access-token-${token}`,
    token: createHash('sha256').update(token).digest('base64url'),
    scopes: JSON.stringify(scopes),
    sessionId,
  });
  return token;
}

export function requestMcp({
  method = 'post',
  token,
  sessionId,
  body,
}: {
  method?: 'post' | 'get' | 'delete';
  token?: string;
  sessionId?: string;
  body?: object;
}) {
  // The Accept header a Streamable HTTP client sends; the transport answers 406 without it.
  const req = request(app)[method]('/mcp').set('Accept', 'application/json, text/event-stream');
  if (token) req.set('Authorization', `Bearer ${token}`);
  if (sessionId) req.set('mcp-session-id', sessionId);
  return req.send(body);
}

/** The JSON-RPC message of an `/mcp` answer: the transport streams it as one SSE `data:` line. */
export function readMcpMessage({ res }: { res: request.Response }): {
  id?: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
} {
  const dataLine = res.text.split('\n').find((line) => line.startsWith('data: '));
  if (!dataLine) throw new Error(`No SSE data line in the MCP answer (status ${res.status}): ${res.text}`);
  return JSON.parse(dataLine.slice('data: '.length));
}

/** Calls one tool over `/mcp` the way a stateless client does: no `initialize`, no session id unless given. */
export function callMcpTool({
  token,
  name,
  args = {},
  sessionId,
}: {
  token: string;
  name: string;
  args?: Record<string, unknown>;
  sessionId?: string;
}) {
  return requestMcp({
    token,
    sessionId,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });
}

/**
 * Insert a test OAuth refresh token into `ba_oauth_refresh_token`.
 * Note: `clientId` here stores the **public clientId** (from `ba_oauth_client.clientId`),
 * matching what better-auth's oauth-provider writes on token issue.
 */
export async function createTestOAuthRefreshToken({
  id = 'test-refresh-token-id',
  token = 'test-refresh-token-value',
  clientId = 'test-public-client-id',
  userId = TEST_AUTH_USER_ID,
  scopes = '["finance:read","profile:read"]',
}: {
  id?: string;
  token?: string;
  clientId?: string;
  userId?: string;
  scopes?: string;
} = {}): Promise<void> {
  await authPool.query(
    `INSERT INTO "ba_oauth_refresh_token" (id, token, "clientId", "userId", scopes, "expiresAt", "createdAt")
     VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '60 days', NOW())
     ON CONFLICT DO NOTHING`,
    [id, token, clientId, userId, scopes],
  );
}

/**
 * Clean up all test OAuth data from auth tables.
 * Deletes in dependency order to avoid FK constraint errors.
 */
export async function cleanupTestOAuthData(): Promise<void> {
  await authPool.query(`DELETE FROM "ba_oauth_access_token" WHERE "userId" = $1`, [TEST_AUTH_USER_ID]);
  await authPool.query(`DELETE FROM "ba_oauth_refresh_token" WHERE "userId" = $1`, [TEST_AUTH_USER_ID]);
  await authPool.query(`DELETE FROM "ba_oauth_consent" WHERE "userId" = $1`, [TEST_AUTH_USER_ID]);
  await authPool.query(`DELETE FROM "ba_oauth_client" WHERE id LIKE 'test-internal-client-id%'`);
}

/**
 * Query the auth DB to count remaining OAuth records for the test user, keyed on
 * the **public clientId** (the value the token/consent rows actually store).
 * Useful for asserting that revocation cleaned up all records.
 */
export async function getTestOAuthRecordCounts({ clientId }: { clientId: string }): Promise<{
  accessTokens: number;
  refreshTokens: number;
  consents: number;
}> {
  const accessTokenResult = await authPool.query(
    `SELECT COUNT(*)::int AS count FROM "ba_oauth_access_token" WHERE "clientId" = $1 AND "userId" = $2`,
    [clientId, TEST_AUTH_USER_ID],
  );
  const refreshTokenResult = await authPool.query(
    `SELECT COUNT(*)::int AS count FROM "ba_oauth_refresh_token" WHERE "clientId" = $1 AND "userId" = $2`,
    [clientId, TEST_AUTH_USER_ID],
  );
  const consentResult = await authPool.query(
    `SELECT COUNT(*)::int AS count FROM "ba_oauth_consent" WHERE "userId" = $1`,
    [TEST_AUTH_USER_ID],
  );

  return {
    accessTokens: accessTokenResult.rows[0]?.count ?? 0,
    refreshTokens: refreshTokenResult.rows[0]?.count ?? 0,
    consents: consentResult.rows[0]?.count ?? 0,
  };
}
