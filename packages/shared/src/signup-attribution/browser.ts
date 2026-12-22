import {
  MAX_ATTRIBUTION_VALUE_LENGTH,
  SIGNUP_ATTRIBUTION_COOKIE,
  SIGNUP_ATTRIBUTION_QUERY_KEYS,
  type SignupAttribution,
} from './index';

const MAX_AGE_SECONDS = 60 * 60 * 24 * 90;

/**
 * Keeps the visitor's first external source in a first-party cookie that the signup request
 * carries to the API, so signups stay attributed when an ad blocker drops PostHog's own requests.
 * Do Not Track visitors get no cookie: the privacy page promises that browser analytics stop for them.
 * A visit with no referrer or tags writes nothing, so a later ad click can still claim the signup.
 */
export function rememberSignupAttribution(): void {
  try {
    if (navigator.doNotTrack === '1') return;
    if (document.cookie.split('; ').some((cookie) => cookie.startsWith(`${SIGNUP_ATTRIBUTION_COOKIE}=`))) return;

    const host = location.hostname.replace(/^www\./, '');
    const attribution: SignupAttribution = {};
    if (document.referrer) {
      const referrer = new URL(document.referrer).hostname;
      if (referrer !== host && !referrer.endsWith(`.${host}`)) attribution.referrer_domain = referrer;
    }
    const params = new URLSearchParams(location.search);
    for (const key of SIGNUP_ATTRIBUTION_QUERY_KEYS) {
      const value = params.get(key);
      if (value) attribution[key] = value.slice(0, MAX_ATTRIBUTION_VALUE_LENGTH);
    }
    if (!Object.keys(attribution).length) return;
    attribution.landing_path = location.pathname.slice(0, MAX_ATTRIBUTION_VALUE_LENGTH);

    document.cookie = `${SIGNUP_ATTRIBUTION_COOKIE}=${encodeURIComponent(JSON.stringify(attribution))}; Domain=${host}; Path=/; Max-Age=${MAX_AGE_SECONDS}; SameSite=Lax; Secure`;
  } catch (error) {
    // Blocked cookie access or a malformed query value must never stop the page from loading.
    console.warn('Signup attribution not saved:', error);
  }
}
