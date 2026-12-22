/**
 * Shared contracts for the lossless Data Backup pipeline. Lives in the shared
 * package so the backend (registry, export service, restore preflight) and the
 * frontend (download/restore UI) branch on the same source of truth and cannot
 * drift independently.
 *
 * Distinct from Data Export (`data-export.ts`): export is human-readable and
 * lossy (names, decimals, no ids); backup is raw storage values and exact
 * ids for a full round-trip.
 */

/**
 * On-disk backup shape version. Restore hard-fails a manifest whose
 * `formatVersion` is greater than this (app too old for the backup).
 *
 * - 1: money columns are integer cents (BIGINT storage); trackers carry the older "budget" names.
 * - 2: trackers use their current names; money is still integer cents.
 * - 3: category trackers are rules trackers; money is still integer cents.
 * - 4: money columns are exact decimal strings (DECIMAL storage) and the money
 *   fields inside JSON columns are decimals. A version 1, 2 or 3 archive is
 *   converted to this shape on restore.
 * - 5: budget assignments carry `autoCover`, and a row may hold nothing else.
 * - 6: custom securities travel in `custom-securities` and `custom-security-prices`.
 */
export const BACKUP_FORMAT_VERSION = 6;

/**
 * Global-catalog subset embedded under `reference/`. Only the security
 * *identity* travels — restore resolves each backup security to the target
 * catalog by natural key (or creates it) so restored holdings/investment
 * transactions can re-link. Prices are deliberately NOT included: they are
 * derived market data the instance refetches from its provider, and letting an
 * uploaded archive write the global SecurityPricing table would let a crafted
 * backup poison prices for securities other users hold. Custom securities are user
 * data, so they and their prices travel in `data/` instead.
 */
export const BACKUP_REFERENCE_FILE_NAMES = ['securities'] as const;
export type BackupReferenceFileName = (typeof BACKUP_REFERENCE_FILE_NAMES)[number];

/** Per-file entry in the manifest's `files` map. Key is the zip path. */
export interface BackupManifestFileEntry {
  /** Row count in the file (1 for the single-object `data/user.json`). */
  rows: number;
  /** Hex SHA-256 of the file bytes, so a truncated/tampered zip is detectable. */
  sha256: string;
}

/**
 * `manifest.json` at the zip root. `user` and `latestMigration` are
 * informational only — restore targets the logged-in uploader and never
 * restores identity or migration state.
 */
export interface BackupManifest {
  formatVersion: number;
  appVersion: string;
  /** Newest applied migration filename at export time, or null if unknown. */
  latestMigration: string | null;
  exportedAt: string;
  user: { username: string; email: string | null };
  /** Keyed by zip path, e.g. `data/categories.json`. Excludes manifest.json itself. */
  files: Record<string, BackupManifestFileEntry>;
}

/**
 * Non-fatal restore outcomes surfaced in the job result. Restore succeeds
 * with these attached rather than failing the whole run.
 */
export type BackupRestoreWarningCode =
  | 'shares_skipped'
  | 'currency_missing'
  | 'unknown_table_ignored'
  | 'unknown_column_dropped'
  | 'table_missing_treated_empty'
  // Backed-up settings failed validation against the current schema; the row was
  // reset to defaults so the rest of the restore could still complete.
  | 'settings_reset'
  // Only the backed-up FIRE settings failed validation; they were dropped and the rest kept.
  | 'fire_settings_reset'
  // The backup carried no settings row; the user's settings fell back to defaults.
  | 'no_settings'
  // A required foreign-key column pointed at data outside this backup (e.g. a
  // hand-edited archive aiming a child row at another user's row); the whole row
  // was dropped rather than attached to foreign data.
  | 'foreign_reference_dropped'
  // A row broke an app-level rule the DB doesn't enforce (e.g. a budget plan cadence
  // the period enumerator can't serve); the row was dropped.
  | 'invalid_row_dropped'
  // A nullable foreign-key column pointed at data outside this backup; the column
  // was reset to null and the row kept.
  | 'foreign_reference_nulled'
  // An HTTP rate source restored without its request headers; the user enters them again.
  | 'rate_source_headers_dropped'
  // An attachment row whose file is no longer stored under the restoring user (deleted
  // since the backup, or the backup came from another account or server), or whose id
  // another row already holds; the row was dropped.
  | 'attachment_file_missing';

/**
 * Built inside the restore worker, which has no request locale, so it carries
 * only a code plus params and the frontend renders the translated text.
 */
export interface BackupRestoreWarning {
  code: BackupRestoreWarningCode;
  /** Table the warning applies to, when table-scoped. */
  table?: string;
  /** How many rows/columns the warning covers, when countable. */
  count?: number;
  /** Foreign-key column, for `foreign_reference_dropped` / `foreign_reference_nulled`. */
  column?: string;
  /** Dropped column names, for `unknown_column_dropped`. */
  columns?: string[];
}

/** Coarse restore phases reported through job progress and the poll fallback. */
export type BackupRestorePhase = 'validating' | 'preparing-securities' | 'wiping' | 'restoring' | 'finalizing';

export interface BackupRestoreProgress {
  phase: BackupRestorePhase;
  /** Restore tier currently inserting, when phase is `restoring`. */
  tier?: number;
  table?: string;
  insertedRows?: number;
}

/** Final job payload: per-table inserted counts plus the warnings list. */
export interface BackupRestoreSummary {
  insertedByTable: Record<string, number>;
  warnings: BackupRestoreWarning[];
}

export type BackupRestoreJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

/** Response of the restore status poll endpoint. */
export interface BackupRestoreStatusResponse {
  jobId: string;
  status: BackupRestoreJobStatus;
  progress?: BackupRestoreProgress;
  summary?: BackupRestoreSummary;
  /** Translated failure reason when status is `failed`. */
  error?: string;
  /** Untranslated technical diagnostics (table, constraint) for support, when available. */
  errorDetail?: string;
}

/**
 * User-scoped restore status for `GET /user/backup/restore/status` (no job id).
 * A restore wipes and replaces every table, so any device must be able to learn a
 * restore is in flight at boot and block until it lands — the frontend calls this
 * on every boot, so it never 404s: `idle` covers "never ran" and "job aged out".
 *
 * State-based (not the poll endpoint's `status` field) so it plugs into the same
 * generic blocking-job watchdog as the base-currency change.
 */
export type BackupRestoreActiveStatus =
  | { state: 'idle' }
  | { state: 'queued'; jobId: string }
  | { state: 'running'; jobId: string; phase?: BackupRestorePhase; insertedRows?: number }
  | { state: 'completed'; jobId: string; summary: BackupRestoreSummary }
  | { state: 'failed'; jobId: string; error: string };

/**
 * SSE payload the restore worker pushes as it advances. The poll endpoint
 * (`BackupRestoreStatusResponse`) is the authoritative status source; this is
 * the live push variant, carrying the same coarse `phase` plus the standard
 * import-progress counters so the shared queue scaffold's default builders can
 * emit it unchanged.
 */
export interface BackupRestoreSseProgress {
  jobId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  /** Coarse restore phase, mirrored from the job's persisted progress. */
  phase?: BackupRestorePhase;
  processedCount: number;
  totalCount: number;
  summary?: BackupRestoreSummary;
  error?: string;
}

/** `daily` comes from the nightly job; `pre-restore` is taken right before a restore from the list. */
export type StoredBackupKind = 'daily' | 'pre-restore';

/** How many stored backups of each kind are kept; the oldest beyond it are deleted. */
export const STORED_BACKUP_RETENTION: Record<StoredBackupKind, number> = { daily: 7, 'pre-restore': 3 };

/** A stored backup this old is deleted while its user's plan does not include backups. */
export const STORED_BACKUP_MAX_AGE_DAYS = 30;

export interface StoredBackup {
  id: string;
  kind: StoredBackupKind;
  createdAt: string;
  sizeBytes: number;
}

/** Tables the restore preview compares; the rest of the backup is restored without a preview. */
export const BACKUP_PREVIEW_TABLES = ['transactions', 'accounts', 'payees', 'tags'] as const;
export type BackupPreviewTable = (typeof BACKUP_PREVIEW_TABLES)[number];

/** Current data measured against the backup, i.e. what a restore would undo. */
export interface BackupPreviewTableDiff {
  addedSinceBackup: number;
  removedSinceBackup: number;
  changedSinceBackup: number;
}

export type StoredBackupRestorePreview = Record<BackupPreviewTable, BackupPreviewTableDiff>;
