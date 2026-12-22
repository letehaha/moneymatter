import { type BrowserName, detectBrowser } from '@/common/utils/device-name';

type PushBlockedHintKey = 'chrome' | 'edge' | 'firefox' | 'safari' | 'ios' | 'other';

const HINT_BY_BROWSER: Record<BrowserName, PushBlockedHintKey> = {
  Edge: 'edge',
  Opera: 'other',
  Firefox: 'firefox',
  Chrome: 'chrome',
  Safari: 'safari',
};

/**
 * Which "notifications are blocked" instructions to show. Where to unblock a site differs per
 * browser, and iOS has no per-site switch: it is the app's entry in system Settings.
 */
export const getPushBlockedHintKey = ({
  userAgent,
  isIOS,
}: {
  userAgent: string;
  isIOS: boolean;
}): PushBlockedHintKey => {
  if (isIOS) return 'ios';

  const browser = detectBrowser({ userAgent });
  return browser ? HINT_BY_BROWSER[browser] : 'other';
};
