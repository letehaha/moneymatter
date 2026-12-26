import { describe, expect, it, jest } from '@jest/globals';
import type { GenericEndpointContext } from 'better-auth';
import type { Pool } from 'pg';

import { createSessionHooks } from './session-hooks';

const mockTrackLogin = jest.fn();

jest.mock('@js/utils/logger', () => ({ logger: { info: jest.fn(), error: jest.fn() } }));
jest.mock('@js/utils/posthog', () => ({ identifyUser: jest.fn(), trackLogin: () => mockTrackLogin() }));
jest.mock('@models/users.model', () => ({ getUserByAuthUserId: async () => ({ id: 1, role: 'common' }) }));

/** Omit `path` for a session created outside a request, where better-auth passes no context. */
const countTrackedLogins = async ({
  path,
  twoFactorEnabled,
  trustCookie,
  signedIn = false,
}: {
  path?: string;
  twoFactorEnabled: boolean;
  trustCookie?: string;
  signedIn?: boolean;
}): Promise<number> => {
  mockTrackLogin.mockClear();
  const query = jest.fn(async (sql: string) => ({
    rows: sql.includes('ba_user') ? [{ email: 'user@example.com', twoFactorEnabled }] : [{ providerId: 'credential' }],
  }));
  const context = path
    ? ({
        path,
        getCookie: (name: string) => (name === 'bt_auth.trust_device' ? trustCookie : null),
        context: {
          createAuthCookie: (name: string) => ({ name: `bt_auth.${name}` }),
          session: signedIn ? { session: { id: 's0' }, user: { id: 'u1' } } : null,
        },
      } as unknown as GenericEndpointContext)
    : undefined;

  await createSessionHooks({ pool: { query } as unknown as Pool }).create.after({ id: 's1', userId: 'u1' }, context);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return mockTrackLogin.mock.calls.length;
};

describe('session create hook login tracking', () => {
  it('counts a two-factor sign-in once, at the code step', async () => {
    expect(await countTrackedLogins({ path: '/sign-in/email', twoFactorEnabled: false })).toBe(1);
    expect(await countTrackedLogins({ path: '/sign-in/email', twoFactorEnabled: true })).toBe(0);
    expect(await countTrackedLogins({ path: '/sign-in/email', twoFactorEnabled: true, trustCookie: 'signed' })).toBe(1);
    expect(await countTrackedLogins({ path: '/two-factor/verify-totp', twoFactorEnabled: true })).toBe(1);
    expect(await countTrackedLogins({ twoFactorEnabled: true })).toBe(1);
  });

  it('skips the session that replaces the current one when two-factor is turned on or off', async () => {
    const signedIn = true;
    expect(await countTrackedLogins({ path: '/two-factor/verify-totp', twoFactorEnabled: true, signedIn })).toBe(0);
    expect(await countTrackedLogins({ path: '/two-factor/disable', twoFactorEnabled: false, signedIn })).toBe(0);
  });
});
