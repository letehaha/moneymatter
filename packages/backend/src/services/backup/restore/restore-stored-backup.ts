import { readStoredBackup, storeBackup } from '../stored-backups.service';
import { preflightRestore } from './preflight';
import { assertNoRestoreInFlight, queueBackupRestore } from './restore-queue';

/**
 * Queue a restore of one of the user's stored backups. The current data is saved as a
 * `pre-restore` backup first, and a failure there aborts: the restore wipes everything,
 * so it never runs without a way back. The checks that can reject the restore run before
 * that save, so retrying while a restore is queued does not push an older `pre-restore`
 * backup out.
 *
 * ponytail: two requests arriving at the same instant can both pass the in-flight check and
 * each store a backup; take a per-user lock here if that is ever seen.
 */
export async function restoreStoredBackup({
  userId,
  id,
  acknowledgeSharing,
}: {
  userId: number;
  id: string;
  acknowledgeSharing?: boolean;
}): Promise<string> {
  const fileContent = (await readStoredBackup({ userId, id })).toString('base64');
  await preflightRestore({ userId, fileContent, acknowledgeSharing, skipOwnerCheck: true });
  await assertNoRestoreInFlight({ userId });
  await storeBackup({ userId, kind: 'pre-restore', keepId: id });
  return queueBackupRestore({ userId, fileContent });
}
