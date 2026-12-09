import type { SignupAttribution } from '@bt/shared/signup-attribution';

import { trackEvent } from '../index';

type SignupMethod = 'email' | 'google' | 'github' | 'apple' | 'passkey';

/**
 * Track user signup event.
 */
export function trackSignup({
  userId,
  email,
  method,
  sessionId,
  attribution = {},
}: {
  userId: string | number;
  email?: string;
  method: SignupMethod;
  sessionId?: string | null;
  attribution?: SignupAttribution;
}): void {
  const entries = Object.entries(attribution);
  trackEvent({
    userId,
    event: 'user_signed_up',
    properties: {
      email,
      signup_method: method,
      ...attribution,
      ...(entries.length && {
        $set_once: Object.fromEntries(entries.map(([key, value]) => [`signup_${key}`, value])),
      }),
    },
    sessionId,
  });
}
