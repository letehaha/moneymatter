import { FEATURES } from '@bt/shared/types';
import { isSelfHost } from '@config/is-self-host';
import { logger } from '@js/utils';
import { connection } from '@models/connection';
import { listStoredBackups, storeBackup } from '@services/backup/stored-backups.service';
import { isBaseCurrencyChangeLocked } from '@services/currencies/base-currency-lock';
import { hasFeature } from '@services/entitlements/feature-trial.service';
import {
  ENTITLEMENT_USER_ATTRIBUTES,
  type EntitlementUser,
  resolveEntitlements,
} from '@services/entitlements/resolve-entitlements.service';
import { subDays } from 'date-fns';
import { QueryTypes } from 'sequelize';

import { createScheduledSync } from './lib/create-scheduled-sync';

/**
 * A session row is refreshed at most once a day, so two days is the narrowest window that
 * still includes everyone who used the app yesterday. Idle accounts are skipped on purpose:
 * backing them up nightly would push their last real states out of the retention.
 */
const ACTIVE_WITHIN_DAYS = 2;

const loadActiveUsers = async ({ now }: { now: Date }): Promise<EntitlementUser[]> =>
  (await connection.sequelize.query(
    `SELECT DISTINCT ${ENTITLEMENT_USER_ATTRIBUTES.map((a) => `u."${a}"`).join(', ')}
       FROM "Users" u
       JOIN ba_session s ON s."userId" = u."authUserId" AND s."updatedAt" >= :activeSince
      ORDER BY u."id"`,
    {
      type: QueryTypes.SELECT,
      replacements: { activeSince: subDays(now, ACTIVE_WITHIN_DAYS) },
    },
  )) as EntitlementUser[];

const hasDailyBackupFor = async ({ userId, now }: { userId: number; now: Date }) => {
  const day = now.toISOString().slice(0, 10);
  return (await listStoredBackups({ userId })).some(
    (backup) => backup.kind === 'daily' && backup.createdAt.startsWith(day),
  );
};

/**
 * Stores one backup per day for every recently active user whose plan includes backups.
 *
 * ponytail: one user at a time on the API process, each export built in memory (about 1 MB
 * today). Move to a queue on a separate worker once `durationMs` or `totalBytes` in the
 * completion log grows enough to delay requests.
 */
export const runAutomaticBackups = async ({ now = new Date() }: { now?: Date } = {}) => {
  const result = { usersDue: 0, usersBackedUp: 0, usersSkipped: 0, usersFailed: 0, totalBytes: 0 };
  if (isSelfHost()) return result;

  const users = await loadActiveUsers({ now });
  result.usersDue = users.length;

  for (const user of users) {
    try {
      const entitlements = await resolveEntitlements({ user });
      if (
        !hasFeature({ entitlements, feature: FEATURES.backup_export }) ||
        (await isBaseCurrencyChangeLocked({ userId: user.id })) ||
        (await hasDailyBackupFor({ userId: user.id, now }))
      ) {
        result.usersSkipped++;
        continue;
      }

      const backup = await storeBackup({ userId: user.id, kind: 'daily', now });
      result.usersBackedUp++;
      result.totalBytes += backup.sizeBytes;
    } catch (error) {
      result.usersFailed++;
      logger.error({ message: `[Automatic Backups] Failed for user ${user.id}`, error: error as Error });
    }
  }

  // Every attempt failing points at an outage (storage, database), which must not log as a completed run.
  if (result.usersFailed > 0 && result.usersBackedUp === 0) {
    throw new Error(`Automatic backups failed for all ${result.usersFailed} attempted users`);
  }

  return result;
};

/** 02:20 UTC sits clear of the hourly bank sync and the 03:15-04:30 purge jobs, which write while a dump reads. */
export const automaticBackupsCron = createScheduledSync({
  name: 'automatic backups',
  cronExpression: '20 2 * * *',
  timeZone: 'UTC',
  scheduleDescription: 'runs daily at 02:20 UTC',
  errorCode: 'AUTOMATIC_BACKUPS_CRON',
  run: () => runAutomaticBackups(),
});
