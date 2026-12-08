import { normalizeTimezone } from '@common/lib/timezone';
import type { CustomRequest } from '@common/types';
import { logger } from '@js/utils/logger';
import { getStoredTimezone } from '@services/user-settings/get-user-timezone';
import { patchUserSettings } from '@services/user-settings/patch-settings';
import { Request } from 'express';

/**
 * The signed-in user's stored timezone, else the `X-Timezone` header, else UTC. A valid header is
 * stored for a user without a zone: shipped iOS builds send the device zone but can't set one, and
 * crons and bank syncs only read the stored zone.
 */
export const requestTimezone = async ({ req }: { req: Request }): Promise<string> => {
  const userId = (req as Partial<CustomRequest>).user?.id;
  const stored = userId ? await getStoredTimezone({ userId }) : null;
  if (stored) return stored;

  const header = req.get('x-timezone');
  if (!header) return 'UTC';
  const zone = await normalizeTimezone({ zone: header });
  if (!zone) {
    logger.warn('[Request timezone] Unknown X-Timezone header, using UTC', { header });
    return 'UTC';
  }
  if (userId) await patchUserSettings({ userId, patch: { timezone: zone } });
  return zone;
};
