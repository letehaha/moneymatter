import type { BackupPreviewTableDiff } from '@bt/shared/types';
import isEqual from 'lodash/isEqual';

export type Row = Record<string, unknown>;

/**
 * Values that move without the user editing the row: base-currency amounts follow
 * exchange rates, and an account's balance follows its transactions and bank syncs.
 */
const isDerivedColumn = ({ column }: { column: string }) =>
  column === 'updatedAt' || column === 'currentBalance' || column === 'seamBalance' || /^ref[A-Z]/.test(column);

/** Only columns both rows carry are compared, so a column added by a later migration is not a change. */
const rowChanged = ({ current, backup }: { current: Row; backup: Row }) =>
  Object.keys(current).some(
    (column) => column in backup && !isDerivedColumn({ column }) && !isEqual(current[column], backup[column]),
  );

export function diffRows({ current, backup }: { current: Row[]; backup: Row[] }): BackupPreviewTableDiff {
  const backupById = new Map(backup.map((row) => [row.id, row]));
  let addedSinceBackup = 0;
  let changedSinceBackup = 0;

  for (const row of current) {
    const backedUp = backupById.get(row.id);
    if (!backedUp) {
      addedSinceBackup++;
      continue;
    }
    backupById.delete(row.id);
    if (rowChanged({ current: row, backup: backedUp })) changedSinceBackup++;
  }

  return { addedSinceBackup, removedSinceBackup: backupById.size, changedSinceBackup };
}
