import type { BackupRestoreWarning } from '@bt/shared/types';
import { DEACTIVATION_REASON } from '@bt/shared/types';
import { CURRENCY_CODE_COLUMNS } from '@common/lib/currency-code-columns';
import Securities from '@models/investments/securities.model';
import { listObjects, storageKey, storagePrefix } from '@services/attachments/storage';
import { encryptCredentials } from '@services/bank-data-providers/utils/credential-encryption';
import { LOGO_FIELD_KEYS } from '@services/brand-logos/apply-manual-logo-patch';
import { copyLogoImageIfPresent } from '@services/logo-images/logo-images.service';
import { syncRefundLinkedFlags } from '@services/tx-refunds/sync-refund-linked-flags';
import type { Transaction } from 'sequelize';
import { validate as isUuid, v7 as uuidv7 } from 'uuid';

import { BACKUP_TABLES, type BackupTableDef } from '../registry';
import type { ArchiveAnalysis, TableColumnPlan } from './analyze-archive';
import { buildInsertRecord, runBulkInsert } from './bulk-insert';
import type { ParsedArchive } from './load-archive';
import { type GuardedFk, buildGuardedReferenceMap, guardRowReferences } from './owned-reference-guard';
import { remapEmbeddedReferences } from './remap-embedded-references';
import { type CustomCurrencyDefinition } from './resolve-custom-currencies';

type Row = Record<string, unknown>;

/** Progress tick after each table finishes inserting. */
type TableProgressCallback = (params: { tier: number; table: string; insertedRows: number }) => void | Promise<void>;

interface InsertContext {
  targetUserId: number;
  /** Backup id → final id of every catalog security the backup references. */
  catalogSecurityIds: Map<string, string>;
  /** Currency codes a restored row may name: the ISO seed plus the custom codes this backup defines. */
  currencyCodes: Set<string>;
  /** Definitions of the backup's custom currencies, keyed by code. */
  customDefinitions: Map<string, CustomCurrencyDefinition>;
  /** Guarded FK columns per backup file name, derived from model metadata. */
  guardedFkMap: Map<string, GuardedFk[]>;
  /** Per-table backup id → final id map, keyed by DB target table name. A guarded
   *  FK is remapped through the target table's map; a value absent from it is
   *  foreign/forged. */
  insertedIds: Map<string, Map<string, string>>;
  transaction: Transaction;
  warnings: BackupRestoreWarning[];
}

/** The attributes of a table whose column is a foreign key to `Currencies`. */
const getCurrencyCodeAttributes = ({ def }: { def: BackupTableDef }): string[] => {
  const table = String(def.model.getTableName());
  const columns = new Set(CURRENCY_CODE_COLUMNS.filter((spec) => spec.table === table).map((spec) => spec.column));

  return Object.entries(def.model.getAttributes())
    .filter(([, attribute]) => attribute.field !== undefined && columns.has(attribute.field))
    .map(([attrName]) => attrName);
};

const hasColumn = ({ plan, field }: { plan: TableColumnPlan; field: string }): boolean =>
  plan.columns.some((c) => c.field === field);

/** Rewrite one row's remappable columns into overrides layered onto the insert record. */
function buildRowOverrides({
  def,
  plan,
  row,
  ctx,
}: {
  def: BackupTableDef;
  plan: TableColumnPlan;
  row: Row;
  ctx: InsertContext;
}): Row {
  const overrides: Row = {};

  // userId / ownerUserId → the logged-in target user (constant substitution).
  if (hasColumn({ plan, field: 'userId' })) overrides.userId = ctx.targetUserId;
  if (hasColumn({ plan, field: 'ownerUserId' })) overrides.ownerUserId = ctx.targetUserId;

  // The validated definition replaces the archive's override and rate-source columns; an ISO row
  // carries none and no logo either. Every row gets every key, keeping the batch's column set uniform.
  if (def.fileName === 'users-currencies') {
    const definition = ctx.customDefinitions.get(String(row.currencyCode));
    overrides.nameOverride = definition?.name ?? null;
    overrides.symbolOverride = definition?.symbol ?? null;
    overrides.decimalsOverride = definition?.decimals ?? null;
    for (const key of LOGO_FIELD_KEYS) overrides[key] = definition ? (row[key] ?? null) : null;

    overrides.rateSource = definition?.rateSourceSetting.rateSource ?? 'manual';
    overrides.rateSourceConfig = definition?.rateSourceSetting.rateSourceConfig ?? null;
    // The request headers never travel: the user enters them again.
    overrides.rateSourceHeadersEncrypted = null;
  }

  // Bank credentials never travel: re-encrypt an empty stub on THIS instance and
  // mark the connection deactivated so it reads as "reconnect required" and is
  // never sync-eligible until the user reconnects. Merge into existing metadata.
  if (def.stripSecret === 'bankCredentials') {
    overrides.credentials = encryptCredentials({});
    overrides.isActive = false;
    const metadata = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Row;
    overrides.metadata = { ...metadata, deactivationReason: DEACTIVATION_REASON.RESTORED };
  }

  // A digest left pending in the archive was meant for the source instance; it never sends from a restore.
  if (def.fileName === 'watchlist-alerts') overrides.pendingEmailPayload = null;

  return overrides;
}

/**
 * Insert one `insert`-mode table. A standalone UUID `id` is kept when it's free
 * and reminted when another user's row already holds it; the resulting backup
 * id → final id map drives every reference rewrite. Self-referential tables
 * (Categories.parentId, AccountGroups.parentGroupId) go in two passes: each row
 * inserts with the parent nulled, then a batched UPDATE repoints each child at
 * its parent's final id once all rows exist.
 *
 * Every foreign-key column that targets a user-owned table is remapped to the
 * inserted final id; a value that isn't the restorer's own (a hand-edited archive
 * aiming a child row at another user's row) drops the row when the column is
 * required, or is nulled when it's nullable. Kept ids are recorded so a dropped
 * parent cascades to its children.
 */
async function insertTable({
  def,
  rows,
  plan,
  ctx,
}: {
  def: BackupTableDef;
  rows: Row[];
  plan: TableColumnPlan;
  ctx: InsertContext;
}): Promise<number> {
  if (rows.length === 0) return 0;

  const selfRefColumns = def.selfRefColumns ?? [];
  const targetTable = String(def.model.getTableName());
  let ownMap = ctx.insertedIds.get(targetTable);
  if (!ownMap) {
    ownMap = new Map<string, string>();
    ctx.insertedIds.set(targetTable, ownMap);
  }

  // A standalone UUID `id` (IdColumn) can be reminted when another user's row
  // already holds it; composite-PK tables (Holdings, join tables) have no such
  // column and rely on their FK columns being remapped by the guard instead.
  const pkAttrs = def.model.primaryKeyAttributes;
  const hasStandaloneId = pkAttrs.length === 1 && pkAttrs[0] === 'id';

  // Probe which backup ids another row already holds, inside the restore tx.
  // After the wipe only other users' rows and this user's rows on their shared
  // accounts survive, so a hit is a real collision.
  // `paranoid: false` so a soft-deleted row still counts as taken — the primary
  // key ignores `deletedAt`, so keeping its id would collide on insert anyway.
  // Chunked so a table with tens of thousands of rows stays under Postgres's
  // bind-parameter cap on a single `id IN (...)`.
  const taken = new Set<string>();
  if (hasStandaloneId) {
    const rowIds = rows
      .map((r) => r.id)
      .filter((id) => id != null)
      .map((id) => String(id));
    const PROBE_CHUNK = 10000;
    for (let i = 0; i < rowIds.length; i += PROBE_CHUNK) {
      const existing = (await def.model.findAll({
        attributes: ['id'],
        where: { id: rowIds.slice(i, i + PROBE_CHUNK) },
        transaction: ctx.transaction,
        paranoid: false,
        raw: true,
      })) as unknown as Array<{ id: string }>;
      for (const e of existing) taken.add(String(e.id));
    }
  }

  const currencyAttributes = getCurrencyCodeAttributes({ def });

  // Self-ref columns are validated in the second pass, not here — exclude them.
  const guardedFks = (ctx.guardedFkMap.get(def.fileName) ?? []).filter((fk) => !selfRefColumns.includes(fk.attrName));

  const secondPass: Array<{ column: string; finalId: string; oldParent: unknown }> = [];
  const records: Row[] = [];

  // Tally dropped rows so each reason becomes one aggregated warning (with a total
  // count) instead of one warning per dropped row.
  let droppedCurrencyCount = 0;
  let droppedInvalidCount = 0;
  const fkDroppedByColumn = new Map<string, number>();
  const fkNulledByColumn = new Map<string, number>();

  const linksPerRefundTx = new Map<string, number>();
  if (def.fileName === 'refund-transactions') {
    for (const row of rows) {
      const refundTxId = String(row.refundTxId);
      linksPerRefundTx.set(refundTxId, (linksPerRefundTx.get(refundTxId) ?? 0) + 1);
    }
  }
  const refundTxIdsWithDroppedLinks = new Set<string>();

  // Only the restoring user's own prefix is consulted, so an archive naming another
  // user's attachment id can never link that user's file.
  let storedAttachmentSizes: Map<string, number> | null = null;
  if (def.fileName === 'transaction-attachments') {
    const objects = await listObjects({ prefix: storagePrefix({ userId: ctx.targetUserId }) });
    storedAttachmentSizes = new Map(objects.map((object) => [object.key, object.size]));
  }
  let droppedMissingFileCount = 0;

  for (const row of rows) {
    const overrides = buildRowOverrides({ def, plan, row, ctx });

    // Another user's custom code passes the foreign key, but this user would hold no definition of it.
    if (currencyAttributes.some((attrName) => row[attrName] != null && !ctx.currencyCodes.has(String(row[attrName])))) {
      droppedCurrencyCount += 1;
      continue;
    }

    if (def.isValidRow && !def.isValidRow({ row })) {
      droppedInvalidCount += 1;
      continue;
    }

    const guard = guardRowReferences({ guardedFks, row, insertedIds: ctx.insertedIds });
    if (!guard.keep) {
      const column = guard.droppedColumn;
      fkDroppedByColumn.set(column, (fkDroppedByColumn.get(column) ?? 0) + 1);
      continue;
    }
    // Catalog prices are shared by every user, so an archive may only write prices of custom securities.
    if (def.fileName === 'custom-security-prices' && ctx.catalogSecurityIds.has(String(row.securityId))) {
      droppedInvalidCount += 1;
      continue;
    }
    // A null-original (external) link must be its refund's only link, and covers the whole refund.
    if (def.fileName === 'refund-transactions' && guard.nulledColumns.includes('originalTxId')) {
      if ((linksPerRefundTx.get(String(row.refundTxId)) ?? 0) > 1) {
        fkDroppedByColumn.set('originalTxId', (fkDroppedByColumn.get('originalTxId') ?? 0) + 1);
        refundTxIdsWithDroppedLinks.add(String(guard.overrides.refundTxId));
        continue;
      }
      if (hasColumn({ plan, field: 'amount' })) guard.overrides.amount = null;
    }
    for (const column of guard.nulledColumns) {
      fkNulledByColumn.set(column, (fkNulledByColumn.get(column) ?? 0) + 1);
    }
    Object.assign(overrides, guard.overrides);

    // The file is keyed by the row id, so a reminted id would point at nothing. The stored
    // size replaces the archive's: it feeds the quota and the download Content-Length.
    if (storedAttachmentSizes) {
      const id = String(row.id);
      const size = storedAttachmentSizes.get(storageKey({ userId: ctx.targetUserId, id }));
      if (taken.has(id) || size === undefined) {
        droppedMissingFileCount += 1;
        continue;
      }
      overrides.size = size;
    }

    // A logo blob has one owner row, which deletes it on edit or delete, so every
    // restored row gets its own copy. Rollback orphans are left to the orphan sweep.
    if (hasColumn({ plan, field: 'logoImageId' }) && row.logoImageId != null && overrides.logoImageId !== null) {
      const id = String(row.logoImageId);
      overrides.logoImageId = isUuid(id) ? await copyLogoImageIfPresent({ id }) : null;
    }

    // Keep the backup id when free, else mint a fresh one; record the mapping so
    // this table's FK referrers and the self-ref second pass resolve to it.
    let finalId: string | undefined;
    if (hasStandaloneId && row.id != null) {
      const oldId = String(row.id);
      finalId = taken.has(oldId) ? uuidv7() : oldId;
      ownMap.set(oldId, finalId);
      overrides.id = finalId;
    }

    for (const column of selfRefColumns) {
      if (row[column] == null || finalId == null) continue;
      secondPass.push({ column, finalId, oldParent: row[column] });
      overrides[column] = null;
    }

    records.push(buildInsertRecord({ row, plan, overrides }));
  }

  if (droppedCurrencyCount > 0) {
    ctx.warnings.push({
      code: 'currency_missing',
      table: def.fileName,
      count: droppedCurrencyCount,
    });
  }
  if (droppedMissingFileCount > 0) {
    ctx.warnings.push({ code: 'attachment_file_missing', table: def.fileName, count: droppedMissingFileCount });
  }
  if (droppedInvalidCount > 0) {
    ctx.warnings.push({
      code: 'invalid_row_dropped',
      table: def.fileName,
      count: droppedInvalidCount,
    });
  }
  for (const [column, count] of fkDroppedByColumn) {
    ctx.warnings.push({ code: 'foreign_reference_dropped', table: def.fileName, column, count });
  }
  for (const [column, count] of fkNulledByColumn) {
    ctx.warnings.push({ code: 'foreign_reference_nulled', table: def.fileName, column, count });
  }

  const inserted = await runBulkInsert({ model: def.model, records, transaction: ctx.transaction });

  // Trashed rows are restored too, and restored rows keep their backup timestamps.
  await syncRefundLinkedFlags({
    transactionIds: [...refundTxIdsWithDroppedLinks],
    transaction: ctx.transaction,
    paranoid: false,
    silent: true,
  });

  for (const selfRefColumn of selfRefColumns) {
    // Repoint each child at its parent's final id; a parent outside this table's
    // own remapped ids (forged, or dropped upstream) stays null.
    const byParent = new Map<string, string[]>();
    const orphanIds: string[] = [];
    for (const { column, finalId, oldParent } of secondPass) {
      if (column !== selfRefColumn) continue;
      const mappedParent = ownMap.get(String(oldParent));
      if (mappedParent === undefined) {
        orphanIds.push(finalId);
        continue;
      }
      const bucket = byParent.get(mappedParent);
      if (bucket) bucket.push(finalId);
      else byParent.set(mappedParent, [finalId]);
    }
    for (const [parent, ids] of byParent) {
      await def.model.update(
        { [selfRefColumn]: parent },
        { where: { id: ids }, transaction: ctx.transaction, paranoid: false },
      );
    }
    if (orphanIds.length) {
      const orphanValues = def.selfRefOrphanValues?.[selfRefColumn];
      if (orphanValues) {
        await def.model.update(orphanValues, {
          where: { id: orphanIds },
          transaction: ctx.transaction,
          paranoid: false,
        });
      }
      ctx.warnings.push({
        code: 'foreign_reference_nulled',
        table: def.fileName,
        column: selfRefColumn,
        count: orphanIds.length,
      });
    }
  }

  return inserted;
}

/**
 * Insert every `insert`-mode backup table in registry (tier) order inside the
 * caller's transaction, applying the ID remaps. `skip`-mode tables (shares,
 * invitations) are recorded as warnings and not restored. Users (updateUser)
 * and UserSettings (zodSettings) are finalized by the orchestrator, not here.
 */
export async function insertRestoreTables({
  archive,
  analysis,
  targetUserId,
  catalogSecurityIds,
  currencyCodes,
  customDefinitions,
  transaction,
  onProgress,
}: {
  archive: ParsedArchive;
  analysis: ArchiveAnalysis;
  targetUserId: number;
  /** Backup id → final id of every catalog security the backup references. */
  catalogSecurityIds: Map<string, string>;
  currencyCodes: Set<string>;
  customDefinitions: Map<string, CustomCurrencyDefinition>;
  transaction: Transaction;
  onProgress?: TableProgressCallback;
}): Promise<{
  insertedByTable: Record<string, number>;
  warnings: BackupRestoreWarning[];
  insertedIds: Map<string, Map<string, string>>;
}> {
  const warnings: BackupRestoreWarning[] = [];
  const insertedByTable: Record<string, number> = {};
  const insertedIds = new Map([[String(Securities.getTableName()), new Map(catalogSecurityIds)]]);

  const ctx: InsertContext = {
    targetUserId,
    catalogSecurityIds,
    currencyCodes,
    customDefinitions,
    guardedFkMap: buildGuardedReferenceMap(),
    insertedIds,
    transaction,
    warnings,
  };

  for (const def of BACKUP_TABLES) {
    if (def.restoreMode === 'skip') {
      const count = archive.data.get(def.fileName)?.length ?? 0;
      // Every backup carries this file even when it's empty — only warn when
      // rows were actually dropped, so a normal restore doesn't show a
      // "skipped 0 rows" warning.
      if (count > 0) {
        warnings.push({
          code: 'shares_skipped',
          table: def.fileName,
          count,
        });
      }
      continue;
    }
    if (def.restoreMode !== 'insert') continue;

    const rows = archive.data.get(def.fileName) ?? [];
    const plan = analysis.plans.get(def.fileName);
    if (!plan || rows.length === 0) continue;

    const inserted = await insertTable({ def, rows, plan, ctx });
    insertedByTable[def.fileName] = inserted;
    await onProgress?.({ tier: def.tier, table: def.fileName, insertedRows: inserted });
  }

  // Owned ids embedded in JSONB / array columns aren't reachable by the scalar FK
  // remap above and some point across tiers, so rewrite them once every owned map
  // is complete.
  await remapEmbeddedReferences({ archive, insertedIds, transaction });

  return { insertedByTable, warnings, insertedIds };
}
