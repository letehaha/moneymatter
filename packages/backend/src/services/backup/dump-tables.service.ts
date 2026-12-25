import type { RecordId } from '@bt/shared/types';
import { t } from '@i18n/index';
import { logger } from '@js/utils/logger';
import { connection as database } from '@models/connection';
import Holdings from '@models/investments/holdings.model';
import InvestmentTransaction from '@models/investments/investment-transaction.model';
import Securities from '@models/investments/securities.model';
import TrackedSecurities from '@models/investments/tracked-securities.model';
import WatchlistItems from '@models/investments/watchlist-items.model';
import isPlainObject from 'lodash/isPlainObject';
import omit from 'lodash/omit';
import { Op, Transaction } from 'sequelize';

import { BACKUP_TABLES, type BackupDumpScope, type BackupFileName, type BackupTableDef } from './registry';
import { createScopeResolver, type ScopeResolver } from './scope-resolver';

type Row = Record<string, unknown>;

/** One serialized file destined for the zip. */
export interface BackupFile {
  /** Path inside the zip, e.g. `data/categories.json`. */
  path: string;
  /** Row count (1 for the single-object `data/user.json`). */
  rows: number;
  buffer: Buffer;
}

export function toBuffer({ value }: { value: unknown }): Buffer {
  return Buffer.from(JSON.stringify(value, null, 2), 'utf8');
}

async function whereForScope({
  scope,
  userId,
  resolver,
}: {
  scope: BackupDumpScope;
  userId: number;
  resolver: ScopeResolver;
}): Promise<Record<string, unknown>> {
  switch (scope.strategy) {
    case 'root':
      return { id: userId };
    case 'userColumn':
      return { [scope.column]: userId };
    case 'viaParent': {
      // Empty id set → `IN (NULL)`, which matches no rows (correct: the user
      // owns no parents, so the child table is empty).
      const parentIds = await resolver.getScope({ scope: scope.parent });
      return { [scope.fk]: { [Op.in]: parentIds } };
    }
  }
}

const isRow = (value: unknown): value is Row => isPlainObject(value);

/**
 * Key ciphertext never travels in an archive: a connection that had a key comes back
 * flagged invalid, asking (in the settings' own locale) for the key again. Legacy
 * `apiKeys`/`customEndpoints` are dropped, not converted: converting would rebuild
 * `connections` from the legacy data alone. Never throws.
 */
export function stripConnectionKeys({ settings }: { settings: unknown }): unknown {
  if (!isRow(settings) || !isRow(settings.ai)) return settings;

  const ai = omit(settings.ai, ['apiKeys', 'customEndpoints']);
  if (ai.connections == null) return { ...settings, ai };
  if (!Array.isArray(ai.connections)) {
    // Fail closed: a shape this can't walk entry by entry might carry ciphertext.
    logger.warn('stripConnectionKeys: settings.ai.connections is not an array; dropping the ai block');
    return omit(settings, 'ai');
  }

  const invalidatedAt = new Date().toISOString();
  const lastError = t({
    key: 'ai.connectionKeyNotInBackup',
    locale: typeof settings.locale === 'string' ? settings.locale : undefined,
  });
  const connections = ai.connections.map((connection: unknown) =>
    isRow(connection) && 'keyEncrypted' in connection
      ? { ...omit(connection, 'keyEncrypted'), status: 'invalid', invalidatedAt, lastError }
      : connection,
  );

  return { ...settings, ai: { ...ai, connections } };
}

function stripAiKeys({ rows }: { rows: Row[] }): void {
  for (const row of rows) row.settings = stripConnectionKeys({ settings: row.settings });
}

async function dumpTable({
  def,
  userId,
  resolver,
}: {
  def: BackupTableDef;
  userId: number;
  resolver: ScopeResolver;
}): Promise<BackupFile> {
  const where = await whereForScope({ scope: def.scope, userId, resolver });

  if (def.single) {
    // Without an explicit field list Sequelize would dump every column (the
    // auth-adjacent ones for Users), so refuse rather than over-export.
    if (!def.fields) {
      throw new Error(`Backup registry misconfig: single table "${def.fileName}" has no fields to dump.`);
    }
    // Users: emit the restorable subset as a single object, not an array.
    const row = (await def.model.findOne({
      where,
      attributes: def.fields as string[],
      raw: true,
    })) as unknown as Row | null;
    return { path: `data/${def.fileName}.json`, rows: row ? 1 : 0, buffer: toBuffer({ value: row ?? {} }) };
  }

  // raw:true is the sanctioned exception to the "no raw on Money" rule: a
  // backup must carry exact DB storage values (decimal strings for money,
  // JSONB, arrays) and bypassing the @MoneyField getters is the point.
  const rows = (await def.model.findAll({ where, raw: true, paranoid: false })) as unknown as Row[];

  if (def.stripSecret === 'aiKeys') stripAiKeys({ rows });
  if (def.stripSecret === 'bankCredentials') {
    for (const row of rows) row.credentials = null;
  }

  return { path: `data/${def.fileName}.json`, rows: rows.length, buffer: toBuffer({ value: rows }) };
}

/**
 * Catalog securities referenced by the user's holdings, investment transactions, watchlist
 * items and tracked securities (the owner-scoped tables carrying a `securityId`). Identity only — restore
 * resolves-or-creates by natural key. Prices are not dumped: derived market data
 * the instance refetches, never trusted from an uploaded backup.
 */
async function dumpReferenceFiles({
  resolver,
  userId,
}: {
  resolver: ScopeResolver;
  userId: number;
}): Promise<BackupFile[]> {
  const portfolioIds = await resolver.getScope({ scope: 'portfolios' });

  let securityIds: RecordId[] = [];
  if (portfolioIds.length > 0) {
    const [holdings, invTx, watchlistItems] = await Promise.all([
      Holdings.findAll({
        where: { portfolioId: { [Op.in]: portfolioIds } },
        attributes: ['securityId'],
        raw: true,
        paranoid: false,
      }),
      InvestmentTransaction.findAll({
        where: { portfolioId: { [Op.in]: portfolioIds } },
        attributes: ['securityId'],
        raw: true,
        paranoid: false,
      }),
      WatchlistItems.findAll({
        where: { portfolioId: { [Op.in]: portfolioIds } },
        attributes: ['securityId'],
        raw: true,
      }),
    ]);
    const ids = [...holdings, ...invTx, ...watchlistItems]
      .map((r) => (r as unknown as { securityId: RecordId | null }).securityId)
      .filter((id): id is RecordId => id != null);
    securityIds = ids;
  }

  const tracked = await TrackedSecurities.findAll({ where: { userId }, attributes: ['securityId'], raw: true });
  securityIds = [...new Set([...securityIds, ...tracked.map((row) => row.securityId)])];

  const securities = securityIds.length
    ? await Securities.findAll({ where: { id: { [Op.in]: securityIds }, ownerUserId: null }, raw: true })
    : [];

  return [{ path: 'reference/securities.json', rows: securities.length, buffer: toBuffer({ value: securities }) }];
}

/**
 * Dump every backup file (data + reference) for one user, or only the named data tables.
 * One repeatable-read transaction spans the dump, so a write landing between two tables
 * cannot leave a child row in the archive without its parent.
 */
export const dumpBackupFiles = (params: { userId: number; fileNames?: readonly BackupFileName[] }) =>
  database.sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, () =>
    dumpBackupFilesInSnapshot(params),
  );

async function dumpBackupFilesInSnapshot({
  userId,
  fileNames,
}: {
  userId: number;
  fileNames?: readonly BackupFileName[];
}): Promise<BackupFile[]> {
  const resolver = createScopeResolver({ userId });

  // Sequential dumps keep peak memory bounded (one materialized table at a
  // time) and let the scope resolver's cache warm before dependents run.
  const dataFiles: BackupFile[] = [];
  for (const def of BACKUP_TABLES) {
    if (fileNames && !fileNames.includes(def.fileName)) continue;
    dataFiles.push(await dumpTable({ def, userId, resolver }));
  }
  if (fileNames) return dataFiles;

  const referenceFiles = await dumpReferenceFiles({ resolver, userId });
  return [...dataFiles, ...referenceFiles];
}
