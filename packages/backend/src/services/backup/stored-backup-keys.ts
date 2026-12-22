import { STORED_BACKUP_RETENTION, type StoredBackupKind } from '@bt/shared/types';

const ID_SOURCE = String.raw`(${Object.keys(STORED_BACKUP_RETENTION).join('|')})-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z`;

export const STORED_BACKUP_ID_PATTERN = new RegExp(`^${ID_SOURCE}$`);

/** Two path levels, like an attachment key, so the local-disk listing reaches it; captures the user id. */
export const STORED_BACKUP_KEY_PATTERN = new RegExp(String.raw`^(\d+)\/backup-${ID_SOURCE}\.zip$`);

export const storedBackupKeyPrefix = ({ userId }: { userId: number }) => `${userId}/backup-`;

/** The key is built from the session's user id, so an id can only ever name the caller's own file. */
export const storedBackupKey = ({ userId, id }: { userId: number; id: string }) =>
  `${storedBackupKeyPrefix({ userId })}${id}.zip`;

/** The id carries the creation time to the second, which is what listings order and prune by. */
export const buildStoredBackupId = ({ kind, createdAt }: { kind: StoredBackupKind; createdAt: Date }) =>
  `${kind}-${createdAt.toISOString().replace(/[-:]|\.\d{3}/g, '')}`;

export const parseStoredBackupKey = ({
  key,
}: {
  key: string;
}): { id: string; kind: StoredBackupKind; createdAt: Date } | null => {
  const match = STORED_BACKUP_KEY_PATTERN.exec(key);
  if (!match) return null;
  const [, , kind, year, month, day, hour, minute, second] = match;
  const createdAt = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
  return {
    kind: kind as StoredBackupKind,
    createdAt,
    id: buildStoredBackupId({ kind: kind as StoredBackupKind, createdAt }),
  };
};
