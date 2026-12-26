import { API_ERROR_CODES, FEATURES } from '@bt/shared/types';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import Users from '@models/users.model';
import { APIError } from 'better-auth';

import { markEmailCodeNotSent, twoFactorGuardPlugin } from './two-factor-guard-plugin';

const mockGetSessionFromCtx = jest.fn<() => Promise<unknown>>();
const mockFindAppUser = jest.fn<() => Promise<unknown>>();
const mockResolveEntitlements = jest.fn<() => Promise<unknown>>();
const mockForgetTrustedDevices = jest.fn<(params: { authUserId: string }) => Promise<void>>();

jest.mock('@i18n/index', () => ({ t: ({ key }: { key: string }) => key }));
jest.mock('@js/utils/logger', () => ({ logger: { error: jest.fn() } }));
jest.mock('@services/entitlements/feature-trial.service', () => ({
  FEATURE_NOT_IN_PLAN_MESSAGE: 'not in plan',
  hasFeature: ({ entitlements, feature }: { entitlements: { features: string[] }; feature: string }) =>
    entitlements.features.includes(feature),
}));
jest.mock('@services/entitlements/resolve-entitlements.service', () => ({
  ENTITLEMENT_USER_ATTRIBUTES: ['id'],
  resolveEntitlements: () => mockResolveEntitlements(),
}));
jest.mock('@services/user/trusted-devices.service', () => ({
  forgetTrustedDevices: (params: { authUserId: string }) => mockForgetTrustedDevices(params),
}));
jest.mock('better-auth/api', () => ({
  createAuthMiddleware: <T>(handler: T): T => handler,
  getSessionFromCtx: () => mockGetSessionFromCtx(),
}));

type Hook = { matcher: (ctx: { path?: string }) => boolean; handler: (ctx: unknown) => Promise<unknown> };

const SESSION = { session: { id: 's1' }, user: { id: 'u1' } };

/** Runs every hook of the given kind that matches the path, as better-auth does. */
const runHooks = async ({ on, path, ctx }: { on: 'before' | 'after'; path?: string; ctx: object }): Promise<void> => {
  const hooks = twoFactorGuardPlugin().hooks[on] as unknown as Hook[];
  for (const hook of hooks.filter(({ matcher }) => matcher({ path }))) await hook.handler(ctx);
};

const enable = (body?: object) => runHooks({ on: 'before', path: '/two-factor/enable', ctx: { body } });

beforeEach(() => {
  mockGetSessionFromCtx.mockReset().mockResolvedValue(SESSION);
  mockFindAppUser.mockReset().mockResolvedValue({ id: 1 });
  jest.spyOn(Users, 'findOne').mockImplementation(() => mockFindAppUser() as ReturnType<typeof Users.findOne>);
  mockResolveEntitlements.mockReset().mockResolvedValue({ features: [FEATURES.two_factor] });
  mockForgetTrustedDevices.mockReset().mockResolvedValue(undefined);
});

describe('twoFactorGuardPlugin', () => {
  it('lets only an entitled user turn two-factor on, and never with the emailed-code method', async () => {
    await expect(enable({ method: 'totp' })).resolves.toBeUndefined();
    await expect(enable()).resolves.toBeUndefined();
    await expect(enable({ method: 'otp' })).rejects.toMatchObject({ body: { code: 'EMAIL_CODE_SIGN_IN_ONLY' } });

    mockResolveEntitlements.mockResolvedValueOnce({ features: [FEATURES.data_export] });
    await expect(enable({ method: 'totp' })).rejects.toMatchObject({
      status: 'PAYMENT_REQUIRED',
      body: { code: API_ERROR_CODES.planRequired },
    });

    mockResolveEntitlements.mockRejectedValueOnce(new Error('db down'));
    await expect(enable({ method: 'totp' })).rejects.toThrow('db down');

    mockFindAppUser.mockResolvedValueOnce(null);
    await expect(enable({ method: 'totp' })).rejects.toMatchObject({ status: 'UNAUTHORIZED' });

    mockGetSessionFromCtx.mockResolvedValueOnce(null);
    await expect(enable({ method: 'totp' })).rejects.toMatchObject({ status: 'UNAUTHORIZED' });
  });

  it('allows emailed codes during the sign-in code step and rejects them for a signed-in user', async () => {
    for (const path of ['/two-factor/send-otp', '/two-factor/verify-otp']) {
      mockGetSessionFromCtx.mockResolvedValueOnce(null);
      await expect(runHooks({ on: 'before', path, ctx: {} })).resolves.toBeUndefined();
      await expect(runHooks({ on: 'before', path, ctx: {} })).rejects.toMatchObject({
        body: { code: 'EMAIL_CODE_SIGN_IN_ONLY' },
      });
    }

    for (const path of ['/two-factor/verify-totp', '/two-factor/disable', undefined]) {
      await expect(runHooks({ on: 'before', path, ctx: {} })).resolves.toBeUndefined();
    }
  });

  it('reports an emailed code that was not sent, only on the request that failed', async () => {
    const path = '/two-factor/send-otp';
    const failed = {};
    markEmailCodeNotSent({ authContext: failed });

    await expect(runHooks({ on: 'after', path, ctx: { context: failed } })).rejects.toMatchObject({
      status: 'SERVICE_UNAVAILABLE',
      body: { code: 'EMAIL_CODE_NOT_SENT' },
    });
    await expect(runHooks({ on: 'after', path, ctx: { context: {} } })).resolves.toBeUndefined();
  });

  it('forgets every trusted device once two-factor is turned off', async () => {
    const newSession = { user: { id: 'u1' } };
    const disable = (context: object) => runHooks({ on: 'after', path: '/two-factor/disable', ctx: { context } });

    await disable({ newSession: null });
    await disable({ newSession, returned: new APIError('BAD_REQUEST') });
    await runHooks({ on: 'after', path: '/two-factor/enable', ctx: { context: { newSession } } });
    expect(mockForgetTrustedDevices).not.toHaveBeenCalled();

    await disable({ newSession, returned: { status: true } });
    expect(mockForgetTrustedDevices).toHaveBeenCalledWith({ authUserId: 'u1' });

    mockForgetTrustedDevices.mockRejectedValueOnce(new Error('db down'));
    await expect(disable({ newSession })).resolves.toBeUndefined();
  });
});
