import { API_ERROR_CODES, SORT_DIRECTIONS, TRANSACTION_SORT_FIELD } from '@bt/shared/types';
import { afterEach, describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';
import * as mcpHelpers from '@tests/helpers/mcp';
import { subDays } from 'date-fns';
import { randomUUID } from 'node:crypto';

// A third-party app sends only its token, never the suite's session cookie.
const bearer = ({ token }: { token: string }) => ({
  headers: { Authorization: `Bearer ${token}` },
  withAuthCookies: false,
});

const expiredSession = async () => {
  const sessionToken = randomUUID();
  await helpers.createTestAuthSession({ token: sessionToken, expiresAt: subDays(new Date(), 1) });
  return `${sessionToken}-id`;
};

describe('REST API with OAuth bearer tokens', () => {
  afterEach(async () => {
    await mcpHelpers.cleanupTestOAuthData();
  });

  it('serves accounts, categories and transactions to a finance:read token', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'] });
    const account = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ name: 'Zap wallet' }),
      raw: true,
    });
    await helpers.createTransaction({ payload: helpers.buildTransactionPayload({ accountId: account.id }) });

    const accounts = await helpers.makeRequest({ method: 'get', url: '/accounts', ...bearer({ token }) });
    const categories = await helpers.makeRequest({ method: 'get', url: '/categories', ...bearer({ token }) });
    const transactions = await helpers.makeRequest({ method: 'get', url: '/transactions', ...bearer({ token }) });

    expect(helpers.extractResponse(accounts).map((a: { name: string }) => a.name)).toContain('Zap wallet');
    expect(helpers.extractResponse(categories).length).toBeGreaterThan(0);
    expect(helpers.extractResponse(transactions)).toHaveLength(1);
  });

  it('serves only the username and email from /user/me', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'] });
    const profile = helpers.extractResponse(await helpers.makeRequest({ method: 'get', url: '/user' }));

    const res = await helpers.makeRequest({ method: 'get', url: '/user/me', ...bearer({ token }) });

    expect(res.statusCode).toBe(200);
    expect(helpers.extractResponse(res)).toEqual({ username: profile.username, email: profile.email });
  });

  it('rejects /user/me without finance:read', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['profile:read'] });

    const res = await helpers.makeRequest({ method: 'get', url: '/user/me', ...bearer({ token }) });

    expect(res.statusCode).toBe(403);
    expect(res.body.response.code).toBe(API_ERROR_CODES.forbidden);
  });

  it('returns an empty transaction list for a user without transactions', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'] });

    const res = await helpers.makeRequest({ method: 'get', url: '/transactions', ...bearer({ token }) });

    expect(res.statusCode).toBe(200);
    expect(helpers.extractResponse(res)).toEqual([]);
  });

  it('creates a transaction with finance:write', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read', 'finance:write'] });
    const account = await helpers.createAccount({ raw: true });

    const res = await helpers.makeRequest({
      method: 'post',
      url: '/transactions',
      payload: helpers.buildTransactionPayload({ accountId: account.id, amount: 42.5 }),
      ...bearer({ token }),
    });

    expect(res.statusCode).toBe(200);
    const [created] = helpers.extractResponse(res);
    expect(created.amount).toBe(42.5);
  });

  it('lists transactions newest-created first, whatever their date', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'] });
    const account = await helpers.createAccount({ raw: true });
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({ accountId: account.id, note: 'today' }),
    });
    await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        note: 'back-dated import',
        time: subDays(new Date(), 30).toISOString(),
      }),
    });

    const res = await helpers.makeRequest({
      method: 'get',
      url: '/transactions',
      payload: { sortBy: TRANSACTION_SORT_FIELD.createdAt, order: SORT_DIRECTIONS.desc },
      ...bearer({ token }),
    });

    expect(helpers.extractResponse(res).map((tx: { note: string }) => tx.note)).toEqual(['back-dated import', 'today']);
  });

  it('rejects a write without finance:write', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'] });
    const account = await helpers.createAccount({ raw: true });

    const res = await helpers.makeRequest({
      method: 'post',
      url: '/transactions',
      payload: helpers.buildTransactionPayload({ accountId: account.id }),
      ...bearer({ token }),
    });

    expect(res.statusCode).toBe(403);
    expect(res.body.response.code).toBe(API_ERROR_CODES.forbidden);
  });

  it('rejects writes from a read-only user', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read', 'finance:write'] });
    const account = await helpers.createAccount({ raw: true });
    await helpers.setUserBilling({ trialEndsAt: subDays(new Date(), 1) });

    const res = await helpers.makeRequest({
      method: 'post',
      url: '/transactions',
      payload: helpers.buildTransactionPayload({ accountId: account.id }),
      ...bearer({ token }),
    });

    expect(res.statusCode).toBe(402);
  });

  it('keeps routes outside the allowlist cookie-only', async () => {
    const token = await mcpHelpers.createTestMcpBearerToken({
      scopes: ['finance:read', 'finance:write', 'finance:delete', 'profile:read'],
    });
    const account = await helpers.createAccount({ raw: true });

    const getById = await helpers.makeRequest({
      method: 'get',
      url: `/accounts/${account.id}`,
      ...bearer({ token }),
    });
    const remove = await helpers.makeRequest({
      method: 'delete',
      url: `/accounts/${account.id}`,
      ...bearer({ token }),
    });
    const settings = await helpers.makeRequest({ method: 'get', url: '/user/settings', ...bearer({ token }) });
    const profile = await helpers.makeRequest({ method: 'get', url: '/user', ...bearer({ token }) });
    const createAccount = await helpers.makeRequest({
      method: 'post',
      url: '/accounts',
      payload: helpers.buildAccountPayload(),
      ...bearer({ token }),
    });

    for (const res of [getById, remove, settings, profile, createAccount]) {
      expect(res.statusCode).toBe(403);
      expect(res.body.response.code).toBe(API_ERROR_CODES.forbidden);
    }
    expect(await helpers.getAccount({ id: account.id, raw: true })).toBeTruthy();
  });

  it('rejects an unknown token', async () => {
    const res = await helpers.makeRequest({ method: 'get', url: '/accounts', ...bearer({ token: 'not-a-token' }) });

    expect(res.statusCode).toBe(401);
    expect(res.body.response.code).toBe(API_ERROR_CODES.unauthorized);
  });

  it('rejects a token of a disabled client', async () => {
    await mcpHelpers.createTestOAuthClient({ disabled: true });
    const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'] });

    const res = await helpers.makeRequest({ method: 'get', url: '/accounts', ...bearer({ token }) });

    expect(res.statusCode).toBe(401);
  });

  it('lets a session cookie win over a bearer header an auth proxy injected', async () => {
    const res = await helpers.makeRequest({
      method: 'get',
      url: '/user/settings',
      headers: { Authorization: 'Bearer proxy-token' },
    });

    expect(res.statusCode).toBe(200);
  });

  describe('tokens bound to an expired web session', () => {
    it('keeps an offline_access token working', async () => {
      const sessionId = await expiredSession();
      const token = await mcpHelpers.createTestMcpBearerToken({
        scopes: ['finance:read', 'offline_access'],
        sessionId,
      });

      const res = await helpers.makeRequest({ method: 'get', url: '/accounts', ...bearer({ token }) });

      expect(res.statusCode).toBe(200);
    });

    it('rejects a token without offline_access', async () => {
      const sessionId = await expiredSession();
      const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'], sessionId });

      const res = await helpers.makeRequest({ method: 'get', url: '/accounts', ...bearer({ token }) });

      expect(res.statusCode).toBe(401);
    });
  });
});
