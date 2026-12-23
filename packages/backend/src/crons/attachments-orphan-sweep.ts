import { FEATURES, STORED_BACKUP_MAX_AGE_DAYS } from '@bt/shared/types';
import AccountGroups from '@models/accounts-groups/account-groups.model';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import Goals from '@models/goals.model';
import Portfolios from '@models/investments/portfolios.model';
import Securities from '@models/investments/securities.model';
import Payees from '@models/payees.model';
import Subscriptions from '@models/subscriptions.model';
import Trackers from '@models/trackers.model';
import TransactionAttachments from '@models/transaction-attachments.model';
import UsersCurrencies from '@models/users-currencies.model';
import Users from '@models/users.model';
import VentureDeals from '@models/venture/venture-deals.model';
import { STORAGE_KEY_PATTERN, deleteObject, listObjects, storageKey } from '@services/attachments/storage';
import { STORED_BACKUP_KEY_PATTERN, parseStoredBackupKey } from '@services/backup/stored-backup-keys';
import { hasFeature } from '@services/entitlements/feature-trial.service';
import { ENTITLEMENT_USER_ATTRIBUTES, resolveEntitlements } from '@services/entitlements/resolve-entitlements.service';
import { LOGO_IMAGE_KEY_PATTERN } from '@services/logo-images/logo-images.service';
import { subDays } from 'date-fns';
import { type Model, type ModelStatic, Op } from 'sequelize';

import { createScheduledSync } from './lib/create-scheduled-sync';

/** Upload writes the blob before the row, so a very young blob may simply be mid-upload. */
const MIN_AGE_MS = 24 * 60 * 60 * 1000;
const LOOKUP_BATCH = 500;
const MASS_DELETE_MIN_SCANNED = 50;

const LOGO_OWNER_MODELS: ModelStatic<Model>[] = [
  Trackers,
  Accounts,
  AccountGroups,
  BankDataProviderConnections,
  Payees,
  Subscriptions,
  Goals,
  UsersCurrencies,
  Portfolios,
  VentureDeals,
  Securities,
];

const findOrphanAttachmentKeys = async ({ keys }: { keys: string[] }): Promise<string[]> => {
  const orphans: string[] = [];
  for (let i = 0; i < keys.length; i += LOOKUP_BATCH) {
    const batch = keys.slice(i, i + LOOKUP_BATCH);
    const ids = batch.map((key) => key.split('/')[1]).filter((id): id is string => Boolean(id));

    const rows = (await TransactionAttachments.findAll({
      where: { id: { [Op.in]: ids } },
      attributes: ['id', 'userId'],
      raw: true,
    })) as unknown as { id: string; userId: number }[];
    const known = new Set(rows.map((row) => storageKey({ userId: row.userId, id: row.id })));

    orphans.push(...batch.filter((key) => !known.has(key)));
  }
  return orphans;
};

const findOrphanLogoKeys = async ({ keys }: { keys: string[] }): Promise<string[]> => {
  const orphans: string[] = [];
  for (let i = 0; i < keys.length; i += LOOKUP_BATCH) {
    const batch = keys.slice(i, i + LOOKUP_BATCH);
    const ids = batch.map((key) => LOGO_IMAGE_KEY_PATTERN.exec(key)![1]!);

    const referenced = new Set<string>();
    for (const model of LOGO_OWNER_MODELS) {
      const rows = (await model.findAll({
        where: { logoImageId: { [Op.in]: ids } },
        attributes: ['logoImageId'],
        // A trashed portfolio or venture deal can still be restored with its logo.
        paranoid: false,
        raw: true,
      })) as unknown as { logoImageId: string }[];
      for (const row of rows) referenced.add(row.logoImageId);
    }

    orphans.push(...batch.filter((_, index) => !referenced.has(ids[index]!)));
  }
  return orphans;
};

/** A stored backup has no row of its own: it is orphaned once its user is gone. */
const findOrphanBackupKeys = async ({ keys }: { keys: string[] }): Promise<string[]> => {
  const orphans: string[] = [];
  for (let i = 0; i < keys.length; i += LOOKUP_BATCH) {
    const batch = keys.slice(i, i + LOOKUP_BATCH);
    const userIds = batch.map((key) => Number(STORED_BACKUP_KEY_PATTERN.exec(key)![1]));

    const rows = (await Users.findAll({
      where: { id: { [Op.in]: userIds } },
      attributes: ['id'],
      raw: true,
    })) as unknown as { id: number }[];
    const existing = new Set(rows.map((row) => row.id));

    orphans.push(...batch.filter((_, index) => !existing.has(userIds[index]!)));
  }
  return orphans;
};

const backupUserIdOf = (key: string) => Number(STORED_BACKUP_KEY_PATTERN.exec(key)![1]);

const findExpiredBackupKeys = async ({ keys, now }: { keys: string[]; now: Date }): Promise<string[]> => {
  const cutoff = subDays(now, STORED_BACKUP_MAX_AGE_DAYS);
  const old = keys.filter((key) => parseStoredBackupKey({ key })!.createdAt < cutoff);
  if (!old.length) return [];

  const users = await Users.findAll({
    where: { id: { [Op.in]: [...new Set(old.map(backupUserIdOf))] } },
    attributes: [...ENTITLEMENT_USER_ATTRIBUTES],
  });
  const lapsed = new Set<number>();
  for (const user of users) {
    const entitlements = await resolveEntitlements({ user });
    if (!hasFeature({ entitlements, feature: FEATURES.backup_export })) lapsed.add(user.id);
  }
  return old.filter((key) => lapsed.has(backupUserIdOf(key)));
};

/**
 * A bucket pointed at the wrong database makes every blob look orphaned, and deletes
 * are unrecoverable, so a sweep that would remove most of what it scanned is refused.
 */
const assertNotMassDelete = ({ orphans, scanned }: { orphans: number; scanned: number }) => {
  if (scanned > MASS_DELETE_MIN_SCANNED && orphans > scanned / 2) {
    throw new Error(
      `Attachments orphan sweep aborted: ${orphans} of ${scanned} blobs have no row. Verify the bucket matches this database.`,
    );
  }
};

/**
 * Daily sweep that removes attachment and logo image blobs with no matching row, the
 * stored backups of deleted users, and old backups of users whose plan lost backups. This is
 * the single cleanup mechanism behind every cascade path — transaction delete, account
 * delete, wipe, restore, user delete, demo cleanup — none of which touch storage themselves.
 *
 * ponytail: lists the whole bucket each run; switch to per-user prefix deletes on those
 * paths once object count makes a full listing slow.
 */
const sweepOrphanBlobs = async ({
  minAgeMs = MIN_AGE_MS,
  now = new Date(),
}: { minAgeMs?: number; now?: Date } = {}): Promise<{
  deleted: number;
  scanned: number;
}> => {
  const cutoff = Date.now() - minAgeMs;
  // A key outside the generated shapes was not written by us: it is never an orphan, and
  // its id segment must not reach the `Op.in` on a UUID column.
  const keys = (await listObjects())
    .filter((object) => object.lastModified.getTime() <= cutoff)
    .map((object) => object.key);
  const attachmentKeys = keys.filter((key) => STORAGE_KEY_PATTERN.test(key));
  const logoKeys = keys.filter((key) => LOGO_IMAGE_KEY_PATTERN.test(key));
  const backupKeys = keys.filter((key) => STORED_BACKUP_KEY_PATTERN.test(key));

  const rowOrphans = [
    ...(await findOrphanAttachmentKeys({ keys: attachmentKeys })),
    ...(await findOrphanLogoKeys({ keys: logoKeys })),
  ];
  const backupOrphans = await findOrphanBackupKeys({ keys: backupKeys });

  // Checked apart: a backup is matched by user id, which another database usually has too,
  // so backups counted with the rest would look alive and hide a wrong-database sweep.
  assertNotMassDelete({ orphans: rowOrphans.length, scanned: attachmentKeys.length + logoKeys.length });
  assertNotMassDelete({ orphans: backupOrphans.length, scanned: backupKeys.length });

  // Picked by age and a live user's plan, not by a missing row, so the mass-delete guard does not apply.
  const expiredBackups = await findExpiredBackupKeys({ keys: backupKeys, now });

  const orphans = [...rowOrphans, ...backupOrphans, ...expiredBackups];
  for (const key of orphans) await deleteObject({ key });

  return { deleted: orphans.length, scanned: attachmentKeys.length + logoKeys.length + backupKeys.length };
};

export const attachmentsOrphanSweepCron = createScheduledSync({
  name: 'attachments orphan sweep',
  cronExpression: '45 3 * * *',
  timeZone: 'UTC',
  scheduleDescription: 'runs daily at 03:45 UTC',
  errorCode: 'ATTACHMENTS_ORPHAN_SWEEP_CRON',
  run: sweepOrphanBlobs,
});
