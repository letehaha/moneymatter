export const getDeviceTimezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

const canonicalTimezone = ({ zone }: { zone: string }): string | null => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
};

/** Whether two IANA names are one zone; link names (`Europe/Kiev`, `Europe/Kyiv`) count as equal. */
export const isSameTimezone = ({ a, b }: { a: string; b: string }): boolean =>
  a === b || (canonicalTimezone({ zone: a }) ?? a) === (canonicalTimezone({ zone: b }) ?? b);
