const EURO_AREA = [
  'AT',
  'BE',
  'CY',
  'DE',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PT',
  'SI',
  'SK',
];

// ponytail: covers the common signup regions; extend when a region keeps getting the fallback.
const REGION_CURRENCY: Record<string, string> = {
  ...Object.fromEntries(EURO_AREA.map((region) => [region, 'EUR'])),
  US: 'USD',
  GB: 'GBP',
  UA: 'UAH',
  PL: 'PLN',
  CA: 'CAD',
  AU: 'AUD',
  NZ: 'NZD',
  CH: 'CHF',
  JP: 'JPY',
  CN: 'CNY',
  IN: 'INR',
  BR: 'BRL',
  MX: 'MXN',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  CZ: 'CZK',
  HU: 'HUF',
  RO: 'RON',
  BG: 'BGN',
  TR: 'TRY',
  IL: 'ILS',
  KR: 'KRW',
  SG: 'SGD',
  HK: 'HKD',
  ZA: 'ZAR',
  AE: 'AED',
  GE: 'GEL',
  KZ: 'KZT',
  MD: 'MDL',
  AR: 'ARS',
  CL: 'CLP',
  CO: 'COP',
  ID: 'IDR',
  TH: 'THB',
  VN: 'VND',
};

// ponytail: the zones of the regions above; a zone missing here falls back to the browser language.
const REGION_TIME_ZONES: Record<string, string[]> = {
  US: [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Phoenix',
    'America/Anchorage',
    'America/Detroit',
    'America/Indiana/Indianapolis',
    'America/Boise',
    'Pacific/Honolulu',
  ],
  CA: [
    'America/Toronto',
    'America/Montreal',
    'America/Vancouver',
    'America/Edmonton',
    'America/Winnipeg',
    'America/Regina',
    'America/Halifax',
    'America/St_Johns',
  ],
  AU: [
    'Australia/Sydney',
    'Australia/Melbourne',
    'Australia/Brisbane',
    'Australia/Perth',
    'Australia/Adelaide',
    'Australia/Hobart',
    'Australia/Darwin',
  ],
  UA: ['Europe/Kyiv', 'Europe/Kiev', 'Europe/Zaporozhye', 'Europe/Uzhgorod'],
  ES: ['Europe/Madrid', 'Atlantic/Canary'],
  CY: ['Asia/Nicosia', 'Europe/Nicosia'],
  IN: ['Asia/Kolkata', 'Asia/Calcutta'],
  KZ: ['Asia/Almaty', 'Asia/Qostanay'],
  GB: ['Europe/London'],
  IE: ['Europe/Dublin'],
  PL: ['Europe/Warsaw'],
  DE: ['Europe/Berlin'],
  FR: ['Europe/Paris'],
  IT: ['Europe/Rome'],
  NL: ['Europe/Amsterdam'],
  BE: ['Europe/Brussels'],
  AT: ['Europe/Vienna'],
  PT: ['Europe/Lisbon'],
  FI: ['Europe/Helsinki'],
  GR: ['Europe/Athens'],
  EE: ['Europe/Tallinn'],
  LV: ['Europe/Riga'],
  LT: ['Europe/Vilnius'],
  SK: ['Europe/Bratislava'],
  SI: ['Europe/Ljubljana'],
  LU: ['Europe/Luxembourg'],
  MT: ['Europe/Malta'],
  HR: ['Europe/Zagreb'],
  CH: ['Europe/Zurich'],
  SE: ['Europe/Stockholm'],
  NO: ['Europe/Oslo'],
  DK: ['Europe/Copenhagen'],
  CZ: ['Europe/Prague'],
  HU: ['Europe/Budapest'],
  RO: ['Europe/Bucharest'],
  BG: ['Europe/Sofia'],
  TR: ['Europe/Istanbul'],
  MD: ['Europe/Chisinau'],
  GE: ['Asia/Tbilisi'],
  IL: ['Asia/Jerusalem'],
  AE: ['Asia/Dubai'],
  JP: ['Asia/Tokyo'],
  CN: ['Asia/Shanghai'],
  KR: ['Asia/Seoul'],
  SG: ['Asia/Singapore'],
  HK: ['Asia/Hong_Kong'],
  ID: ['Asia/Jakarta'],
  TH: ['Asia/Bangkok'],
  VN: ['Asia/Ho_Chi_Minh'],
  NZ: ['Pacific/Auckland'],
  BR: ['America/Sao_Paulo'],
  MX: ['America/Mexico_City'],
  AR: ['America/Argentina/Buenos_Aires'],
  CL: ['America/Santiago'],
  CO: ['America/Bogota'],
  ZA: ['Africa/Johannesburg'],
};

const TIME_ZONE_REGION = Object.fromEntries(
  Object.entries(REGION_TIME_ZONES).flatMap(([region, zones]) => zones.map((zone) => [zone, region])),
);

const FALLBACK_CURRENCY = 'USD';

const regionOf = ({ tag }: { tag: string }): string | undefined => {
  try {
    return new Intl.Locale(tag).maximize().region;
  } catch {
    return undefined;
  }
};

export type CurrencySuggestionSource = 'timeZoneAndLanguage' | 'timeZone' | 'language' | 'fallback';

/**
 * The time zone's currency wins, as it says where the user is; the browser language says what they
 * read. Either only counts when the app offers that currency; else USD, else the first one.
 */
export const suggestCurrency = ({
  locales,
  timeZone,
  available,
}: {
  locales: readonly string[];
  timeZone?: string;
  available: string[];
}): { code: string; source: CurrencySuggestionSource } | null => {
  const offered = ({ region }: { region: string | undefined }) => {
    const code = region ? REGION_CURRENCY[region] : undefined;
    return code && available.includes(code) ? code : undefined;
  };
  const languageCodes = locales
    .map((tag) => offered({ region: regionOf({ tag }) }))
    .filter((code): code is string => !!code);
  const zoneCode = offered({ region: timeZone ? TIME_ZONE_REGION[timeZone] : undefined });

  if (zoneCode) {
    return { code: zoneCode, source: languageCodes[0] === zoneCode ? 'timeZoneAndLanguage' : 'timeZone' };
  }
  if (languageCodes[0]) return { code: languageCodes[0], source: 'language' };

  const fallback = available.includes(FALLBACK_CURRENCY) ? FALLBACK_CURRENCY : available[0];
  return fallback ? { code: fallback, source: 'fallback' } : null;
};
