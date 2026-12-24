import {
  ATTACHMENT_MIME_TYPES,
  type BackupReferenceFileName,
  CUSTOM_SECURITY_TYPES,
  SECURITY_PROVIDER,
} from '@bt/shared/types';
import { latestDateString } from '@common/utils/date';
import { connection } from '@models/index';
import { isRestorablePlanRow } from '@services/budget-plans/validate-cadence';
import { Model, type ModelStatic } from 'sequelize';

type AnyModel = ModelStatic<Model>;

// Models by class name, as Sequelize registered them. A misspelled name is
// caught by the load-time check at the bottom and by the drift unit test.
const models = connection.sequelize.models;

/**
 * Parent whose owned-id set scopes an indirect table's dump. Resolved once
 * per export in the scope resolver; join tables that carry no `userId` filter
 * on the parent's ids instead.
 */
export type BackupParentScope =
  | 'accounts'
  | 'categories'
  | 'payees'
  | 'loanDetails'
  | 'portfolios'
  | 'transactions'
  | 'transactionSplits'
  | 'transactionGroups'
  | 'transactionTemplates'
  | 'trackers'
  | 'subscriptions'
  | 'ventureEvents'
  | 'subscriptionPeriods'
  | 'importBatches'
  | 'budgetPlans'
  | 'budgetLines'
  | 'trackerLines'
  | 'goals'
  | 'watchlistItems'
  | 'customSecurities';

/**
 * How a table's rows are selected for the current user.
 * - `root`: the Users row itself (`where id = userId`).
 * - `userColumn`: a direct owner column (`userId` or `ownerUserId`).
 * - `viaParent`: no owner column — filter its `fk` against a parent's ids.
 */
export type BackupDumpScope =
  | { strategy: 'root' }
  | { strategy: 'userColumn'; column: 'userId' | 'ownerUserId' }
  | { strategy: 'viaParent'; fk: string; parent: BackupParentScope };

/**
 * How a table's rows are handled on restore. The export path ignores all of
 * these except `stripSecret`/`single`; the restore path reads them.
 * - `insert`: bulkInsert the rows verbatim.
 * - `updateUser`: UPDATE the target Users row with `fields` only.
 * - `zodSettings`: upsert through `ZodSettingsSchema.parse`, never raw JSONB.
 * - `skip`: kept in the file, not restored (counterpart users are missing).
 */
export type BackupRestoreMode = 'insert' | 'updateUser' | 'zodSettings' | 'skip';

export interface BackupTableDef<Name extends string = BackupFileName> {
  fileName: Name;
  model: AnyModel;
  /** Insert order on restore; wipe/delete runs in reverse. */
  tier: number;
  scope: BackupDumpScope;
  restoreMode: BackupRestoreMode;
  /** Emit a single object (not an array) and dump only `fields`. Users only. */
  single?: boolean;
  /** Restorable column subset for `updateUser`. */
  fields?: readonly string[];
  /** Soft-delete model — dumped with `paranoid: false` so trash travels too. */
  paranoid?: boolean;
  /** Self-referential parent columns needing the two-pass restore. */
  selfRefColumns?: readonly string[];
  /** Per self-ref column: values written to a row whose parent did not restore. */
  selfRefOrphanValues?: Record<string, Record<string, unknown>>;
  /** Encrypted blob to blank before writing (undecryptable on another instance). */
  stripSecret?: 'bankCredentials' | 'aiKeys';
  /** Drop a row on restore that breaks an app-level rule the DB constraints don't cover. */
  isValidRow?: (params: { row: Record<string, unknown> }) => boolean;
}

/**
 * Every user-owned table, dumped and (except `skip`) restored. Ordered by
 * restore tier. Money/decimal/JSONB/array columns are all dumped as their exact
 * storage values via `raw: true` — see the export service.
 */
const TABLE_DEFS = [
  // tier 1 — the Users row is updated in place on restore, never inserted.
  {
    fileName: 'user',
    model: models.Users,
    tier: 1,
    scope: { strategy: 'root' },
    restoreMode: 'updateUser',
    single: true,
    fields: ['defaultCategoryId', 'avatar', 'firstName', 'lastName', 'middleName', 'totalBalance'],
  },

  // tier 2
  {
    fileName: 'user-settings',
    model: models.UserSettings,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'zodSettings',
    stripSecret: 'aiKeys',
  },
  // The user's own rows of the securities catalog; the shared rows travel in `reference/`.
  {
    fileName: 'custom-securities',
    model: models.Securities,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'ownerUserId' },
    restoreMode: 'insert',
    isValidRow: ({ row }) =>
      row.providerName === SECURITY_PROVIDER.custom &&
      [row.symbol, row.name].every((value) => typeof value === 'string' && value.trim() !== '') &&
      (CUSTOM_SECURITY_TYPES as readonly unknown[]).includes(row.securityType),
  },
  {
    fileName: 'users-currencies',
    model: models.UsersCurrencies,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'categories',
    model: models.Categories,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    selfRefColumns: ['parentId'],
  },
  {
    fileName: 'tags',
    model: models.Tags,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'payees',
    model: models.Payees,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'tag-reminders',
    model: models.TagReminders,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'payee-ignored-names',
    model: models.PayeeIgnoredNames,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'notifications',
    model: models.Notifications,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'venture-platforms',
    model: models.VenturePlatforms,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    paranoid: true,
  },
  {
    fileName: 'bank-data-provider-connections',
    model: models.BankDataProviderConnections,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    stripSecret: 'bankCredentials',
  },
  {
    fileName: 'account-groups',
    model: models.AccountGroup,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    selfRefColumns: ['parentGroupId'],
  },
  {
    fileName: 'transaction-automations',
    model: models.TransactionAutomations,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },

  // tier 3
  // Catalog prices stay out: they are refetched from the market-data provider, and writing them from
  // an archive would let a crafted backup poison prices for securities other users hold.
  {
    fileName: 'custom-security-prices',
    model: models.SecurityPricing,
    tier: 3,
    scope: { strategy: 'viaParent', fk: 'securityId', parent: 'customSecurities' },
    restoreMode: 'insert',
    isValidRow: ({ row }) =>
      /^\d+(\.\d+)?$/.test(String(row.priceClose)) &&
      String(row.date).slice(0, 10) <= latestDateString({ date: new Date() }),
  },
  {
    fileName: 'accounts',
    model: models.Accounts,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'account-groupings',
    model: models.AccountGrouping,
    tier: 3,
    scope: { strategy: 'viaParent', fk: 'accountId', parent: 'accounts' },
    restoreMode: 'insert',
  },
  {
    fileName: 'subscriptions',
    model: models.Subscriptions,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'transaction-templates',
    model: models.TransactionTemplates,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'payee-aliases',
    model: models.PayeeAliases,
    tier: 3,
    scope: { strategy: 'viaParent', fk: 'payeeId', parent: 'payees' },
    restoreMode: 'insert',
  },
  {
    fileName: 'payee-tags',
    model: models.PayeeTags,
    tier: 3,
    scope: { strategy: 'viaParent', fk: 'payeeId', parent: 'payees' },
    restoreMode: 'insert',
  },
  {
    fileName: 'category-tags',
    model: models.CategoryTags,
    tier: 3,
    scope: { strategy: 'viaParent', fk: 'categoryId', parent: 'categories' },
    restoreMode: 'insert',
  },
  {
    fileName: 'user-exchange-rates',
    model: models.UserExchangeRates,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'portfolios',
    model: models.Portfolios,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    paranoid: true,
  },
  {
    fileName: 'venture-deals',
    model: models.VentureDeals,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    paranoid: true,
  },
  {
    fileName: 'vehicles',
    model: models.Vehicles,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'loan-details',
    model: models.LoanDetails,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'transaction-groups',
    model: models.TransactionGroups,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'trackers',
    model: models.Trackers,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'import-batches',
    model: models.ImportBatches,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-plans',
    model: models.BudgetPlans,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    paranoid: true,
    isValidRow: isRestorablePlanRow,
  },
  {
    fileName: 'goals',
    model: models.Goals,
    tier: 3,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },

  // tier 4
  {
    fileName: 'loan-payment-tags',
    model: models.LoanPaymentTags,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'loanDetailsId', parent: 'loanDetails' },
    restoreMode: 'insert',
  },
  {
    fileName: 'transactions',
    model: models.Transactions,
    tier: 4,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    paranoid: true,
    selfRefColumns: ['mergedIntoId', 'paymentParentId'],
    selfRefOrphanValues: { paymentParentId: { paymentAmount: null, paymentLinkSnapshot: null } },
  },
  {
    fileName: 'balances',
    model: models.Balances,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'accountId', parent: 'accounts' },
    restoreMode: 'insert',
  },
  {
    fileName: 'holdings',
    model: models.Holdings,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'portfolioId', parent: 'portfolios' },
    restoreMode: 'insert',
  },
  {
    fileName: 'investment-transactions',
    model: models.InvestmentTransaction,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'portfolioId', parent: 'portfolios' },
    restoreMode: 'insert',
  },
  {
    fileName: 'portfolio-balances',
    model: models.PortfolioBalances,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'portfolioId', parent: 'portfolios' },
    restoreMode: 'insert',
  },
  {
    fileName: 'watchlist-sections',
    model: models.WatchlistSections,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'portfolioId', parent: 'portfolios' },
    restoreMode: 'insert',
  },
  {
    fileName: 'watchlist-items',
    model: models.WatchlistItems,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'portfolioId', parent: 'portfolios' },
    restoreMode: 'insert',
  },
  {
    fileName: 'watchlist-alerts',
    model: models.WatchlistAlerts,
    tier: 6,
    scope: { strategy: 'viaParent', fk: 'itemId', parent: 'watchlistItems' },
    restoreMode: 'insert',
  },
  {
    fileName: 'portfolio-transfers',
    model: models.PortfolioTransfers,
    tier: 4,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'venture-events',
    model: models.VentureEvents,
    tier: 4,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'subscription-candidates',
    model: models.SubscriptionCandidates,
    tier: 4,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'import-batch-account-effects',
    model: models.ImportBatchAccountEffects,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'importBatchId', parent: 'importBatches' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-line-groups',
    model: models.BudgetLineGroups,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'planId', parent: 'budgetPlans' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-periods',
    model: models.BudgetPeriods,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'planId', parent: 'budgetPlans' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-plan-accounts',
    model: models.BudgetPlanAccounts,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'planId', parent: 'budgetPlans' },
    restoreMode: 'insert',
  },
  {
    fileName: 'goal-accounts',
    model: models.GoalAccounts,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'goalId', parent: 'goals' },
    restoreMode: 'insert',
  },
  {
    fileName: 'tracker-lines',
    model: models.TrackerLines,
    tier: 4,
    scope: { strategy: 'viaParent', fk: 'trackerId', parent: 'trackers' },
    restoreMode: 'insert',
  },

  // tier 5
  {
    fileName: 'transaction-splits',
    model: models.TransactionSplits,
    tier: 5,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  // Rows only: the files stay in attachment storage.
  {
    fileName: 'transaction-attachments',
    model: models.TransactionAttachments,
    tier: 5,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
    isValidRow: ({ row }) => (ATTACHMENT_MIME_TYPES as readonly unknown[]).includes(row.mimeType),
  },
  {
    fileName: 'transaction-tags',
    model: models.TransactionTags,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'transactionId', parent: 'transactions' },
    restoreMode: 'insert',
  },
  {
    fileName: 'transaction-group-items',
    model: models.TransactionGroupItems,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'groupId', parent: 'transactionGroups' },
    restoreMode: 'insert',
  },
  {
    fileName: 'tracker-transactions',
    model: models.TrackerTransactions,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'trackerId', parent: 'trackers' },
    restoreMode: 'insert',
  },
  {
    fileName: 'tracker-categories',
    model: models.TrackerCategories,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'trackerId', parent: 'trackers' },
    restoreMode: 'insert',
  },
  {
    fileName: 'tracker-tags',
    model: models.TrackerTags,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'trackerId', parent: 'trackers' },
    restoreMode: 'insert',
  },
  {
    fileName: 'refund-transactions',
    model: models.RefundTransactions,
    tier: 5,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'subscription-transactions',
    model: models.SubscriptionTransactions,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'subscriptionId', parent: 'subscriptions' },
    restoreMode: 'insert',
  },
  {
    fileName: 'subscription-tags',
    model: models.SubscriptionTags,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'subscriptionId', parent: 'subscriptions' },
    restoreMode: 'insert',
  },
  {
    fileName: 'transaction-template-tags',
    model: models.TransactionTemplateTags,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'templateId', parent: 'transactionTemplates' },
    restoreMode: 'insert',
  },
  {
    fileName: 'subscription-periods',
    model: models.SubscriptionPeriods,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'subscriptionId', parent: 'subscriptions' },
    restoreMode: 'insert',
  },
  {
    fileName: 'transfer-suggestion-dismissals',
    model: models.TransferSuggestionDismissals,
    tier: 5,
    scope: { strategy: 'userColumn', column: 'userId' },
    restoreMode: 'insert',
  },
  {
    fileName: 'venture-event-links',
    model: models.VentureEventLinks,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'ventureEventId', parent: 'ventureEvents' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-lines',
    model: models.BudgetLines,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'planId', parent: 'budgetPlans' },
    restoreMode: 'insert',
  },
  {
    fileName: 'tracker-line-categories',
    model: models.TrackerLineCategories,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'lineId', parent: 'trackerLines' },
    restoreMode: 'insert',
  },
  {
    fileName: 'tracker-suggestions',
    model: models.TrackerSuggestions,
    tier: 5,
    scope: { strategy: 'viaParent', fk: 'trackerId', parent: 'trackers' },
    restoreMode: 'insert',
  },

  // tier 6
  {
    fileName: 'transaction-split-tags',
    model: models.TransactionSplitTags,
    tier: 6,
    scope: { strategy: 'viaParent', fk: 'splitId', parent: 'transactionSplits' },
    restoreMode: 'insert',
  },
  {
    fileName: 'subscription-period-notifications',
    model: models.SubscriptionPeriodNotifications,
    tier: 6,
    scope: { strategy: 'viaParent', fk: 'periodId', parent: 'subscriptionPeriods' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-line-categories',
    model: models.BudgetLineCategories,
    tier: 6,
    scope: { strategy: 'viaParent', fk: 'lineId', parent: 'budgetLines' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-line-goals',
    model: models.BudgetLineGoals,
    tier: 6,
    scope: { strategy: 'viaParent', fk: 'lineId', parent: 'budgetLines' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-assignments',
    model: models.BudgetAssignments,
    tier: 6,
    scope: { strategy: 'viaParent', fk: 'lineId', parent: 'budgetLines' },
    restoreMode: 'insert',
  },
  {
    fileName: 'budget-line-notes',
    model: models.BudgetLineNotes,
    tier: 6,
    scope: { strategy: 'viaParent', fk: 'lineId', parent: 'budgetLines' },
    restoreMode: 'insert',
  },

  // Exported for completeness, skipped on restore: they reference counterpart
  // users (sharedWithUserId / inviteeUserId) that don't exist on another instance.
  {
    fileName: 'resource-shares',
    model: models.ResourceShares,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'ownerUserId' },
    restoreMode: 'skip',
  },
  {
    fileName: 'share-invitations',
    model: models.ShareInvitations,
    tier: 2,
    scope: { strategy: 'userColumn', column: 'ownerUserId' },
    restoreMode: 'skip',
  },
] as const satisfies readonly BackupTableDef<string>[];

export type BackupFileName = (typeof TABLE_DEFS)[number]['fileName'];
export const BACKUP_TABLES: readonly BackupTableDef[] = TABLE_DEFS;

interface BackupReferenceDef {
  fileName: BackupReferenceFileName;
  model: AnyModel;
}

/**
 * Global catalog subset embedded under `reference/`. Not owner-scoped: dumped
 * as the exact catalog Securities rows the user's holdings and investment transactions
 * reference (identity only), then resolve-or-create on restore. Their prices are NOT
 * dumped — see `custom-security-prices`.
 */
export const REFERENCE_TABLES: readonly BackupReferenceDef[] = [{ fileName: 'securities', model: models.Securities }];

interface BackupExcludedDef {
  model: AnyModel;
  reason: string;
}

/**
 * Tables deliberately left out of the backup. Listed explicitly so the
 * drift-guard unit test forces a backup decision for every registered model —
 * a new model added without one fails that test.
 */
export const BACKUP_EXCLUDED: readonly BackupExcludedDef[] = [
  {
    model: models.Currencies,
    reason:
      'Global ISO seed, referenced by natural code. A custom code is a bare stub: its definition travels in users-currencies and restore recreates the stub.',
  },
  {
    model: models.ExchangeRates,
    reason: 'Global; self-heals via startup backfill (1999→today) plus the daily rate cron.',
  },
  { model: models.BrandLogos, reason: 'Global logo cache, re-resolved by domain string.' },
  { model: models.SecurityCurrencyCache, reason: 'Global symbol→currency cache, re-resolved on demand.' },
  {
    model: models.BillingSubscriptions,
    reason:
      'Mirror of Stripe and the App Store, keyed to a provider customer — the provider re-sends it, restoring it would bind another account.',
  },
  {
    model: models.BillingWebhookEvents,
    reason: 'Webhook dedupe markers for the Stripe and App Store accounts, meaningless outside them.',
  },
  {
    model: models.Gifts,
    reason: 'Paid gift codes tied to a Stripe payment and a recipient email, not data the redeemer owns.',
  },
  {
    model: models.DeviceTokens,
    reason: 'APNs push tokens of the devices signed in to this server; a device registers again after sign-in.',
  },
  { model: models.SignupLedger, reason: 'Global signup/trial ledger keyed by email hash, not per-user data.' },
  {
    model: models.FeatureUsages,
    reason: 'Feature-trial counters. Restoring them would hand back spent tries on every restore.',
  },
  {
    model: models.UserActiveDays,
    reason: "Server-side activity log for this server's own jobs, not data the user owns.",
  },
  {
    model: models.UserFeedbackEmails,
    reason: 'Record of feedback emails this server sent; restoring it elsewhere means nothing there.',
  },
  {
    model: models.PushSubscriptions,
    reason:
      "Device-bound push endpoints and keys tied to one browser profile and this instance's VAPID key; restored elsewhere they would push to dead or foreign devices.",
  },
  {
    model: models.ChatThreads,
    reason:
      'Short-lived, self-expiring conversation log that holds untrusted copies of documents. Wipe and restore delete it explicitly (destroyUserOwnedData), because it is not walked through this registry.',
  },
  {
    model: models.ChatMessages,
    reason:
      'Belongs to a chat thread: private conversation history, expires with the thread and is deleted by wipe and restore.',
  },
  {
    model: models.ChatProposals,
    reason:
      'Cards carry the ids of the data that existed when they were proposed; restored into other data they could be approved against the wrong rows. Applied cards live and die with their thread.',
  },
  {
    model: models.ChatAttachments,
    reason:
      'Context files a user attached to a chat message, kept as prepared content that expires with the thread; never part of the finance data.',
  },
];

const unresolved = [...BACKUP_TABLES, ...REFERENCE_TABLES, ...BACKUP_EXCLUDED].filter((t) => !t.model);
if (unresolved.length) {
  throw new Error(`Backup registry has ${unresolved.length} entries whose model name is not registered with Sequelize`);
}
