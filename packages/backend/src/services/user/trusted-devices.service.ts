import { authPool } from '@config/auth';

// better-auth keeps one `ba_verification` row per trusted browser: identifier `trust-device-<random>`,
// value = the user id. It holds no browser or IP, so the devices cannot be listed by name.
const TRUST_DEVICE_IDENTIFIER = 'trust-device-%';

export async function countTrustedDevices({ authUserId }: { authUserId: string }): Promise<number> {
  const result = await authPool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM ba_verification
     WHERE identifier LIKE $1 AND value = $2 AND "expiresAt" > NOW()`,
    [TRUST_DEVICE_IDENTIFIER, authUserId],
  );
  return result.rows[0]?.count ?? 0;
}

/** Every browser the user ticked "Trust this device" on is asked for a code at its next sign-in. */
export async function forgetTrustedDevices({ authUserId }: { authUserId: string }): Promise<void> {
  await authPool.query(`DELETE FROM ba_verification WHERE identifier LIKE $1 AND value = $2`, [
    TRUST_DEVICE_IDENTIFIER,
    authUserId,
  ]);
}
