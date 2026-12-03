import { API_ERROR_CODES } from '@bt/shared/types';
import { isSelfHost } from '@config/is-self-host';
import { t } from '@i18n/index';
import { ConflictError, ValidationError } from '@js/errors';
import Users from '@models/users.model';
import { getEmailForUser } from '@services/sharing/find-user-by-email.service';
import { getOwnedSharedResourceSummary, hasSharedResources } from '@services/user/wipe-user-data.service';

import { loadValidatedArchive } from './load-validated-archive';

/**
 * Synchronous gate run before enqueuing a restore. Fully validates the upload —
 * base64/zip readability, manifest format version, per-file SHA-256, JSON
 * parseability, the column tolerance against the live schema, and every amount
 * against its currency's minor-unit range — rejecting
 * with a 422 (`ValidationError`) and a human-readable reason on any hard
 * failure. Then, like the wipe flow, it requires `acknowledgeSharing` when the
 * user owns shared resources, throwing the same 409 contract
 * (`wipeDataSharingAcknowledgementRequired`) so the frontend reuses the wipe UX.
 */
export async function preflightRestore({
  userId,
  fileContent,
  acknowledgeSharing,
  skipOwnerCheck,
}: {
  userId: number;
  fileContent: string;
  acknowledgeSharing?: boolean;
  /** For an archive read from the user's own stored backups, which no upload can reach. */
  skipOwnerCheck?: boolean;
}): Promise<void> {
  const { archive } = await loadValidatedArchive({ fileContent });
  if (!isSelfHost() && !skipOwnerCheck) await assertArchiveOwner({ userId, manifestUser: archive.manifest.user });

  if (!acknowledgeSharing) {
    const summary = await getOwnedSharedResourceSummary({ userId });
    if (hasSharedResources(summary)) {
      throw new ConflictError({
        code: API_ERROR_CODES.wipeDataSharingAcknowledgementRequired,
        message:
          'Restoring a backup replaces all your current data and will revoke access for other users currently sharing your resources.',
        details: { sharedResources: summary },
      });
    }
  }
}

async function assertArchiveOwner({
  userId,
  manifestUser,
}: {
  userId: number;
  manifestUser: { username: string; email: string | null };
}): Promise<void> {
  const [user, email] = await Promise.all([
    Users.findByPk(userId, { attributes: ['username'] }),
    getEmailForUser({ userId }),
  ]);

  const sameEmail = Boolean(manifestUser.email && email && manifestUser.email.toLowerCase() === email.toLowerCase());
  const sameUsername = Boolean(user && manifestUser.username === user.username);
  if (!sameEmail && !sameUsername) {
    throw new ValidationError({ message: t({ key: 'backup.restore.errors.differentAccount' }) });
  }
}
