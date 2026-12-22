export const SIGNUP_ATTRIBUTION_COOKIE = 'mm_attribution';

export const SIGNUP_ATTRIBUTION_QUERY_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
] as const;

export const SIGNUP_ATTRIBUTION_KEYS = ['referrer_domain', 'landing_path', ...SIGNUP_ATTRIBUTION_QUERY_KEYS] as const;

/** Keeps the cookie far under the ~4 KB browser limit, past which the whole cookie is dropped. */
export const MAX_ATTRIBUTION_VALUE_LENGTH = 200;

export type SignupAttribution = Partial<Record<(typeof SIGNUP_ATTRIBUTION_KEYS)[number], string>>;

/** The cookie is set by the browser, so anything outside the known string fields is dropped. */
export function parseSignupAttribution({ raw }: { raw: string | null | undefined }): SignupAttribution {
  if (!raw) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};

  const attribution: SignupAttribution = {};
  for (const key of SIGNUP_ATTRIBUTION_KEYS) {
    const value = (parsed as Record<string, unknown>)[key];
    if (typeof value === 'string' && value) attribution[key] = value.slice(0, MAX_ATTRIBUTION_VALUE_LENGTH);
  }
  return attribution;
}
