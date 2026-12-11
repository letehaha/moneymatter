import { createUserReadThroughCache } from '@common/lib/user-read-through-cache';

import type { RedactedSettingsSchema } from './redact-key-material';

const isSettingsObject = ({ value }: { value: unknown }): boolean =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const userSettingsCache = createUserReadThroughCache<RedactedSettingsSchema>({
  namespace: 'user_settings:v1',
  logPrefix: 'UserSettingsCache',
  ttl: 300,
  validate: isSettingsObject,
});

export const invalidateUserSettingsCache = userSettingsCache.invalidate;
