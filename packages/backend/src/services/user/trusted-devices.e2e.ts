import { API_RESPONSE_STATUS } from '@bt/shared/types';
import { authPool } from '@config/auth';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

const verificationIds = async () =>
  (await authPool.query<{ id: string }>(`SELECT id FROM ba_verification ORDER BY id`)).rows.map((row) => row.id);

describe('/user/trusted-devices', () => {
  it("counts and forgets only the signed-in user's unexpired trusted devices", async () => {
    for (const res of [
      await helpers.withoutSession(() => helpers.countTrustedDevices()),
      await helpers.withoutSession(() => helpers.forgetTrustedDevices()),
    ]) {
      expect(res.statusCode).toBe(401);
      expect(res.body.status).toBe(API_RESPONSE_STATUS.error);
    }

    expect(await helpers.countTrustedDevices({ raw: true })).toEqual({ count: 0 });
    expect((await helpers.forgetTrustedDevices()).statusCode).toBe(200);

    await helpers.createTestAuthUser({ id: 'other-auth-user' });
    await helpers.createTestVerification({ id: 'laptop' });
    await helpers.createTestVerification({ id: 'phone' });
    await helpers.createTestVerification({ id: 'expired', expiresAt: new Date(Date.now() - DAY_MS) });
    await helpers.createTestVerification({ id: 'foreign', userId: 'other-auth-user' });
    await helpers.createTestVerification({ id: 'reset-password', identifier: 'reset-password:token' });

    expect(await helpers.countTrustedDevices({ raw: true })).toEqual({ count: 2 });

    // A lapsed plan makes the account read-only; forgetting devices must still work.
    await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY_MS) });
    expect((await helpers.forgetTrustedDevices()).statusCode).toBe(200);
    expect(await helpers.countTrustedDevices({ raw: true })).toEqual({ count: 0 });
    expect(await verificationIds()).toEqual(['foreign', 'reset-password']);
  });
});
