import { ChangelogNotificationPayload, NOTIFICATION_PREFERENCE_DEFAULTS, NOTIFICATION_TYPES } from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import Notifications from '@models/notifications.model';
import { QueryTypes } from 'sequelize';

import { connection } from '../../models';
import { withTransaction } from '../common/with-transaction';

const RECENT_ACTIVITY_DAYS = 30;

interface CreateReleaseNotificationParams {
  version: string;
  releaseName: string;
  releaseUrl: string;
  releaseDate: string;
}

/**
 * Gets user IDs of users who have been active in the last N days.
 * Uses the ba_session table from better-auth to determine activity.
 * `onlyAppUpdatesOn` drops users who turned off the app updates notification.
 */
export async function getRecentlyActiveUserIds({
  onlyAppUpdatesOn = false,
}: { onlyAppUpdatesOn?: boolean } = {}): Promise<number[]> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - RECENT_ACTIVITY_DAYS);

  // Query ba_session to get unique authUserIds, then join with Users to get app user IDs
  const results = (await connection.sequelize.query(
    `
    SELECT DISTINCT u.id
    FROM "Users" u
    INNER JOIN ba_session s ON u."authUserId" = s."userId"
    LEFT JOIN "UserSettings" us ON us."userId" = u.id
    WHERE s."updatedAt" >= :cutoffDate
      AND (NOT :onlyAppUpdatesOn OR COALESCE(us.settings #>> '{notifications,appUpdates,enabled}', :appUpdatesDefault) <> 'false')
  `,
    {
      replacements: {
        cutoffDate,
        onlyAppUpdatesOn,
        appUpdatesDefault: String(NOTIFICATION_PREFERENCE_DEFAULTS.appUpdates.enabled),
      },
      type: QueryTypes.SELECT,
    },
  )) as { id: number }[];

  return results.map((r) => r.id);
}

/**
 * Checks if a release notification for this version already exists for any user.
 * Used for deduplication when webhook fires multiple times.
 */
async function releaseNotificationExists({ version }: { version: string }): Promise<boolean> {
  const existing = await Notifications.findOne({
    where: {
      type: NOTIFICATION_TYPES.changelog,
      payload: {
        version,
      },
    },
  });

  return existing !== null;
}

/**
 * Creates release notifications for all recently active users.
 * Skips if notification for this version already exists (deduplication).
 */
export const createReleaseNotifications = withTransaction(
  async ({ version, releaseName, releaseUrl, releaseDate }: CreateReleaseNotificationParams): Promise<number> => {
    // Check for duplicate
    if (await releaseNotificationExists({ version })) {
      logger.info(`Release notification for ${version} already exists, skipping`);
      return 0;
    }

    // Get recently active users
    const userIds = await getRecentlyActiveUserIds({ onlyAppUpdatesOn: true });

    if (userIds.length === 0) {
      logger.info('No recently active users found for release notification');
      return 0;
    }

    logger.info(`Creating release notifications for ${userIds.length} users`);

    const payload: ChangelogNotificationPayload = {
      version,
      releaseName,
      releaseUrl,
      releaseDate,
    };

    // Bulk create notifications for all users
    // Frontend builds display title from payload with i18n, this is just for DB
    const notifications = userIds.map((userId) => ({
      userId,
      type: NOTIFICATION_TYPES.changelog,
      title: `New version ${version}`,
      message: null,
      payload,
    }));

    await Notifications.bulkCreate(notifications);

    logger.info(`Created ${notifications.length} release notifications for version ${version}`);

    return notifications.length;
  },
);
