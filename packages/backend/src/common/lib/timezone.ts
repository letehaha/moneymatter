import { ValidationError } from '@js/errors';
import { connection } from '@models/connection';
import { QueryTypes } from 'sequelize';

const intlCanonical = ({ zone }: { zone: string }): string | null => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone.toLowerCase();
  } catch {
    return null;
  }
};

const loadPgZones = async (): Promise<Map<string, string>> => {
  const rows: { name: string }[] = await connection.sequelize.query('SELECT name FROM pg_timezone_names', {
    type: QueryTypes.SELECT,
  });
  const usable = rows.flatMap(({ name }) => {
    const canonical = intlCanonical({ zone: name });
    return canonical ? [{ name, canonical }] : [];
  });
  const zones = new Map<string, string>();
  for (const { name, canonical } of usable) zones.set(canonical, name);
  for (const { name } of usable) zones.set(name.toLowerCase(), name);
  return zones;
};

let pgZones: Promise<Map<string, string>> | null = null;

const getPgZones = () => {
  pgZones ??= loadPgZones().catch((error) => {
    pgZones = null;
    throw error;
  });
  return pgZones;
};

/**
 * `zone` as a name both Postgres and Intl accept, or null when either rejects it.
 * Intl's canonical names can be legacy links (`Europe/Kiev`) that Postgres lacks, so the zone
 * is matched against `pg_timezone_names` directly or via Intl's canonical form.
 */
export const normalizeTimezone = async ({ zone }: { zone: string }): Promise<string | null> => {
  const zones = await getPgZones();
  const canonical = intlCanonical({ zone });
  return zones.get(zone.toLowerCase()) ?? (canonical ? zones.get(canonical) : undefined) ?? null;
};

export const normalizeTimezoneOrThrow = async ({ zone }: { zone: string }): Promise<string> => {
  const normalized = await normalizeTimezone({ zone });
  if (!normalized) throw new ValidationError({ message: `Unknown timezone "${zone}"` });
  return normalized;
};
