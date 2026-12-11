import { getDefaultValue } from '@common/helpers/get-default-value-from-zod-schema';
import UserSettings, { ZodSettingsSchema } from '@models/user-settings.model';

import { type RedactedSettingsSchema, redactKeyMaterial } from './redact-key-material';
import { userSettingsCache } from './user-settings-cache';

/**
 * Stored settings with key material redacted, or null when no row exists yet.
 * Read-through cached in Redis outside active transactions so settings and timezone lookups
 * share one entry without risking rollback poisoning or stale in-transaction reads.
 */
export const getStoredUserSettings = ({ userId }: { userId: number }): Promise<RedactedSettingsSchema | null> =>
  userSettingsCache.getOrLoad({
    userId,
    load: async () => {
      const userSettings = await UserSettings.findOne({
        where: { userId },
        attributes: ['settings'],
      });
      return userSettings ? redactKeyMaterial({ settings: userSettings.settings }) : null;
    },
  });

export const getUserSettings = async ({ userId }: { userId: number }): Promise<RedactedSettingsSchema> => {
  const stored = await getStoredUserSettings({ userId });
  const defaults = getDefaultValue(ZodSettingsSchema);

  if (!stored) {
    return defaults;
  }

  // Merge defaults with stored settings to include any new fields
  return { ...defaults, ...stored };
};
