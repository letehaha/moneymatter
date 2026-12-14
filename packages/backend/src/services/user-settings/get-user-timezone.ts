import { normalizeTimezone } from '@common/lib/timezone';
import { logger } from '@js/utils/logger';
import UserSettings from '@models/user-settings.model';
import { Op } from 'sequelize';

import { getStoredUserSettings } from './get-user-settings';

/** Each user's stored timezone, null when unset or no longer a known zone. Every id gets an entry. */
const getStoredTimezones = async ({ userIds }: { userIds: number[] }): Promise<Map<number, string | null>> => {
  const storedByUser = new Map<number, string | undefined>();
  if (userIds.length === 1) {
    const userId = userIds[0]!;
    const settings = await getStoredUserSettings({ userId });
    storedByUser.set(userId, settings?.timezone);
  } else if (userIds.length > 1) {
    const rows = await UserSettings.findAll({
      where: { userId: { [Op.in]: userIds } },
      attributes: ['userId', 'settings'],
    });
    for (const row of rows) storedByUser.set(row.userId, row.settings.timezone);
  }

  const zones = new Map<number, string | null>();
  for (const userId of userIds) {
    const stored = storedByUser.get(userId);
    const zone = stored ? await normalizeTimezone({ zone: stored }) : null;
    if (stored && !zone) logger.warn('[User timezone] Stored timezone is unknown, ignoring it', { userId, stored });
    zones.set(userId, zone);
  }
  return zones;
};

export const getStoredTimezone = async ({ userId }: { userId: number }): Promise<string | null> =>
  (await getStoredTimezones({ userIds: [userId] })).get(userId) ?? null;

/** Each user's stored timezone, UTC when unset or no longer a known zone. Every id gets an entry. */
export const getUserTimezones = async ({ userIds }: { userIds: number[] }): Promise<Map<number, string>> =>
  new Map([...(await getStoredTimezones({ userIds }))].map(([userId, zone]) => [userId, zone ?? 'UTC']));

export const getUserTimezone = async ({ userId }: { userId: number }): Promise<string> =>
  (await getStoredTimezone({ userId })) ?? 'UTC';
