import { BACKUP_PREVIEW_TABLES, type StoredBackupRestorePreview } from '@bt/shared/types';

import { type Row, diffRows } from './diff-backup-rows';
import { dumpBackupFiles } from './dump-tables.service';
import { loadBackupArchive } from './restore/load-archive';
import { readStoredBackup } from './stored-backups.service';

/**
 * The rows a user sees and a restore replaces: trashed transactions count as gone, and
 * transactions on someone else's shared account are left alone by a restore.
 */
const comparableRows = ({ tables }: { tables: Map<string, Row[]> }): Map<string, Row[]> => {
  const ownAccountIds = new Set((tables.get('accounts') ?? []).map((row) => row.id));
  const transactions = (tables.get('transactions') ?? []).filter(
    (row) => row.deletedAt == null && ownAccountIds.has(row.accountId),
  );
  return new Map(tables).set('transactions', transactions);
};

/** What restoring a stored backup would undo, for the tables a user recognises. */
export async function previewStoredBackupRestore({
  userId,
  id,
}: {
  userId: number;
  id: string;
}): Promise<StoredBackupRestorePreview> {
  const fileContent = (await readStoredBackup({ userId, id })).toString('base64');
  // Parsed without the restore's money rounding, and the live rows are dumped the same way
  // an export writes them, so an untouched row compares equal on both sides.
  const archive = await loadBackupArchive({ fileContent });
  const files = await dumpBackupFiles({ userId, fileNames: BACKUP_PREVIEW_TABLES });

  const current = comparableRows({
    tables: new Map(
      files.map((file) => [file.path.slice('data/'.length, -'.json'.length), JSON.parse(file.buffer.toString('utf8'))]),
    ),
  });
  const backup = comparableRows({ tables: archive.data });

  return Object.fromEntries(
    BACKUP_PREVIEW_TABLES.map((table) => [
      table,
      diffRows({ current: current.get(table) ?? [], backup: backup.get(table) ?? [] }),
    ]),
  ) as StoredBackupRestorePreview;
}
