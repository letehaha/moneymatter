import { STORED_BACKUP_RETENTION, type StoredBackup, type StoredBackupKind } from '@bt/shared/types';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import { logger } from '@js/utils/logger';
import { deleteObject, getObjectStream, listObjects, putObject } from '@services/attachments/storage';
import type { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';

import { exportUserBackup } from './export-backup.service';
import {
  buildStoredBackupId,
  parseStoredBackupKey,
  storedBackupKey,
  storedBackupKeyPrefix,
} from './stored-backup-keys';

/** Newest first, ordered by the timestamp in the key: a storage `lastModified` moves when a file is copied. */
export async function listStoredBackups({ userId }: { userId: number }): Promise<StoredBackup[]> {
  const backups: StoredBackup[] = [];
  for (const object of await listObjects({ prefix: storedBackupKeyPrefix({ userId }) })) {
    const parsed = parseStoredBackupKey({ key: object.key });
    if (!parsed) continue;
    backups.push({
      id: parsed.id,
      kind: parsed.kind,
      createdAt: parsed.createdAt.toISOString(),
      sizeBytes: object.size,
    });
  }
  return backups.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getStoredBackupFile({
  userId,
  id,
}: {
  userId: number;
  id: string;
}): Promise<{ backup: StoredBackup; stream: Readable }> {
  const backup = (await listStoredBackups({ userId })).find((entry) => entry.id === id);
  if (!backup) throw new NotFoundError({ message: t({ key: 'backup.stored.notFound' }) });
  return { backup, stream: await getObjectStream({ key: storedBackupKey({ userId, id }) }) };
}

export async function readStoredBackup({ userId, id }: { userId: number; id: string }): Promise<Buffer> {
  const { stream } = await getStoredBackupFile({ userId, id });
  return buffer(stream);
}

/**
 * Export the user's data into their storage folder, then drop that kind's backups beyond its
 * retention. `keepId` is never dropped: a restore names the backup it is about to read from.
 */
export async function storeBackup({
  userId,
  kind,
  now = new Date(),
  keepId,
}: {
  userId: number;
  kind: StoredBackupKind;
  now?: Date;
  keepId?: string;
}): Promise<StoredBackup> {
  const { buffer: body, contentType } = await exportUserBackup({ userId });
  const createdAt = new Date(Math.floor(now.getTime() / 1000) * 1000);
  const id = buildStoredBackupId({ kind, createdAt });
  await putObject({ key: storedBackupKey({ userId, id }), body, contentType });

  // The backup is already stored, so a pruning failure is reported without failing the caller.
  try {
    const sameKind = (await listStoredBackups({ userId })).filter((backup) => backup.kind === kind);
    for (const expired of sameKind.slice(STORED_BACKUP_RETENTION[kind])) {
      if (expired.id !== keepId) await deleteObject({ key: storedBackupKey({ userId, id: expired.id }) });
    }
  } catch (error) {
    logger.error(
      { message: `Pruning stored ${kind} backups failed for user ${userId}`, error: error as Error },
      { code: 'STORED_BACKUP_PRUNE_FAILED' },
    );
  }

  return { id, kind, createdAt: createdAt.toISOString(), sizeBytes: body.length };
}
