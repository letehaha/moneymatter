import {
  ACCOUNT_TYPES,
  type DeleteImportBatchResponse,
  TRANSACTION_TRANSFER_NATURE,
  isTwoLegTransfer,
} from '@bt/shared/types';
import { t } from '@i18n/index';
import { LockedError, NotFoundError, ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import ImportBatchAccountEffects from '@models/import-batch-account-effects.model';
import ImportBatches from '@models/import-batches.model';
import { countTransactions, findTransactions, updateTransactions } from '@models/transactions-query';
import { trashedWhere } from '@models/transactions-query/deletion-where';
import { IMPORT_BATCH_ID_SQL } from '@models/transactions-query/where-builders';
import * as Transactions from '@models/transactions.model';
import { deleteAccountById } from '@services/accounts.service';
import { absorbBalanceAdjustment } from '@services/accounts/absorb-balance-adjustment';
import { lockAccountRow } from '@services/accounts/lock-account-row';
import { type RowRuleRow, SEAM_ACCOUNT_ATTRIBUTES, getSeamStart, isUserRow } from '@services/accounts/seam';
import { revalueBalanceHistory } from '@services/balances/revalue-balance-history.service';
import { withTransaction } from '@services/common/with-transaction';
import { isAwaitingFirstLinkSync } from '@services/import-export/core/assert-import-target-sync-settled';
import { isImportBatchUnfinished } from '@services/import-export/core/unfinished-import';
import { bulkDelete } from '@services/transactions/bulk-delete';
import { destroyTrashedRows } from '@services/transactions/trash/delete-trashed';
import { Op, literal, where as sequelizeWhere } from 'sequelize';

interface DeleteImportBatchParams {
  userId: number;
  batchId: string;
  /** Explicit opt-in to hard-delete a transfer's other leg when it lies outside the
   *  batch (a pre-existing manual transaction the import got linked to). Default
   *  `false` unlinks the batch's own leg to `transfer_out_wallet` instead, leaving the
   *  external transaction untouched. */
  deleteLinkedTransfers?: boolean;
  /** Rows above this count throw `ImportBatchTooLargeError` instead of deleting.
   *  The background worker passes `Infinity`, which deletes row by row. */
  maxRows?: number;
}

// The inline undo runs in one transaction, where each row's balance cascade slows the
// next one; above this the background job deletes row by row (see delete-batch-queue.ts).
const MAX_SYNC_BATCH_DELETE_TRANSACTIONS = 100;

export class ImportBatchTooLargeError extends Error {
  readonly rowCount: number;

  constructor({ rowCount }: { rowCount: number }) {
    super(`Import batch has ${rowCount} rows, above the synchronous cap`);
    this.rowCount = rowCount;
  }
}

/** Legs of different batches are each other's external twins; legs without `batchId` form one batch. */
export type BatchLeg = {
  id: string;
  transferId: string | null;
  transferNature: TRANSACTION_TRANSFER_NATURE;
  batchId?: string;
};

type TwinRow = RowRuleRow & { id: string; transferId: string; accountId: string };

/** Returns a predicate true for a row a sync made the bank's (on a provider account, not a user row). */
const loadIsBankRow = async ({ rows }: { rows: (RowRuleRow & { accountId: string })[] }) => {
  const providerAccounts = new Map<string, Accounts>(
    (
      await Accounts.findAll({
        where: {
          id: { [Op.in]: [...new Set(rows.map((row) => row.accountId))] },
          type: { [Op.ne]: ACCOUNT_TYPES.system },
        },
        attributes: ['id', ...SEAM_ACCOUNT_ATTRIBUTES],
      })
    ).map((account) => [account.id, account]),
  );
  return (row: RowRuleRow & { accountId: string }) => {
    const account = providerAccounts.get(row.accountId);
    return !!account && !isUserRow({ account, transaction: row });
  };
};

/**
 * Two-leg transfer legs whose twin lies outside the leg's own batch. `twinIds` holds only the twins
 * undo may delete: a twin that is a bank row (a sync merged into it) can only be unlinked.
 * Pairs are trashed together, so a trashed leg's twin is a trashed row, and a live leg's twin a live one.
 */
export const findExternalTransferTwins = async ({ legs, trashed }: { legs: BatchLeg[]; trashed: boolean }) => {
  const linkedLegs = legs.filter((row) => isTwoLegTransfer(row.transferNature) && row.transferId);
  if (linkedLegs.length === 0) {
    return { twinIds: [] as string[], legsWithTwin: [] as BatchLeg[], legsWithBankTwin: [] as BatchLeg[] };
  }

  // Unauthenticated on purpose, mirroring `deleteTransaction`'s own cascade lookup: a
  // cross-user (shared-account) transfer's twin can belong to a different userId.
  const twins = (await findTransactions({
    planned: 'include',
    access: 'unscoped-internal',
    balanceAdjustments: 'include',
    completeness: 'all',
    paranoid: !trashed,
    where: {
      transferId: { [Op.in]: [...new Set(linkedLegs.map((row) => row.transferId!))] },
      ...(trashed ? trashedWhere : {}),
    },
    attributes: ['id', 'transferId', 'accountId', 'accountType', 'isPlanned', 'time', 'externalData'],
    raw: true,
  })) as unknown as TwinRow[];

  const isBankTwin = await loadIsBankRow({ rows: twins });

  const twinsByTransferId = new Map<string, TwinRow[]>();
  for (const twin of twins) {
    twinsByTransferId.set(twin.transferId, [...(twinsByTransferId.get(twin.transferId) ?? []), twin]);
  }

  const batchIdByLegId = new Map(legs.map((row) => [row.id, row.batchId]));
  const deletableTwinIds = new Set<string>();
  const legsWithBankTwin: BatchLeg[] = [];
  const legsWithTwin = linkedLegs.filter((leg) => {
    const external = (twinsByTransferId.get(leg.transferId!) ?? []).filter(
      ({ id }) => !batchIdByLegId.has(id) || batchIdByLegId.get(id) !== leg.batchId,
    );
    for (const twin of external) if (!isBankTwin(twin)) deletableTwinIds.add(twin.id);
    if (external.some(isBankTwin)) legsWithBankTwin.push(leg);
    return external.length > 0;
  });

  return { twinIds: [...deletableTwinIds], legsWithTwin, legsWithBankTwin };
};

// Undoing while the importer still writes rows and has yet to absorb leaves the
// balance shifted by whatever lands after the undo.
const assertImportFinished = ({ batch }: { batch: ImportBatches | null }) => {
  if (batch && isImportBatchUnfinished({ batch })) {
    throw new LockedError({ message: t({ key: 'importExport.batchDeleteImportStillRunning' }) });
  }
};

const readUndoTargets = async ({
  userId,
  stamp,
  batch,
}: {
  userId: number;
  stamp: string;
  batch: ImportBatches | null;
}) => {
  const effects = batch ? await ImportBatchAccountEffects.findAll({ where: { importBatchId: batch.id } }) : [];

  const rows = (await Transactions.findWithFilters({
    planned: 'exclude',
    access: { creator: userId },
    completeness: 'all',
    balanceAdjustments: 'include',
    // The uuid column matches any letter case, the stamp is matched as text.
    batchId: stamp,
    attributes: ['id', 'accountId', 'transferId', 'transferNature'],
    isRaw: true,
  })) as unknown as {
    id: string;
    accountId: string;
    transferId: string | null;
    transferNature: TRANSACTION_TRANSFER_NATURE;
  }[];

  // Trashed rows of the batch go for good too; their balance was taken back when they were trashed.
  const trashedRows = await findTransactions({
    planned: 'exclude',
    access: { creator: userId },
    completeness: 'all',
    balanceAdjustments: 'include',
    paranoid: false,
    where: {
      ...trashedWhere,
      [Op.and]: [sequelizeWhere(literal(IMPORT_BATCH_ID_SQL), stamp)],
    },
    attributes: ['id', 'transferId', 'transferNature'],
  });

  // A batch row merged into a bank row is the bank's now and stays. Its marker would let an Unmatch
  // bring back a row of an undone import, so the marker goes. Trashed rows included.
  const mergedRows = await findTransactions({
    planned: 'exclude',
    access: { creator: userId },
    completeness: 'all',
    balanceAdjustments: 'include',
    paranoid: false,
    where: {
      [Op.and]: [
        sequelizeWhere(
          literal(`lower("Transactions"."externalData"#>>'{manualMatch,original,externalData,importDetails,batchId}')`),
          stamp.toLowerCase(),
        ),
      ],
    },
    attributes: ['id', 'accountId'],
  });

  // An effect that only marks a created account is left out: this transaction writes
  // nothing to that account, so its being bank-linked must not block the undo.
  const absorbedEffects = effects.filter((effect) => !effect.absorbedAmount.isZero());
  const accountIds = [
    ...new Set([
      ...rows.map((row) => row.accountId),
      ...mergedRows.map((row) => row.accountId),
      ...absorbedEffects.map((effect) => effect.accountId),
    ]),
  ].toSorted((a, b) => a.localeCompare(b));

  return { effects, rows, trashedRows, mergedRows, absorbedEffects, accountIds };
};

/** Takes the account locks, then the batch row lock, reads what to undo under them, runs every
 *  refusal check and unlinks external transfer twins. `null` when there is nothing to undo. */
const planUndo = async ({
  userId,
  batchId,
  deleteLinkedTransfers = false,
  maxRows = MAX_SYNC_BATCH_DELETE_TRANSACTIONS,
}: DeleteImportBatchParams) => {
  const unlockedBatch = await ImportBatches.findOne({ where: { userId, batchId } });
  assertImportFinished({ batch: unlockedBatch });
  const stamp = unlockedBatch?.batchId ?? batchId;
  const unlockedTargets = await readUndoTargets({ userId, stamp, batch: unlockedBatch });

  // Accounts first, in sorted id order, then the batch row: finalize and unlink insert effect rows,
  // whose foreign key locks the batch row, while they hold the account lock.
  // FOR UPDATE before any row is deleted: the delete hooks take FOR NO KEY UPDATE, and upgrading
  // that to the reversal's FOR UPDATE afterwards deadlocks against a concurrent insert on the account.
  const lockedAccounts = new Map<string, Awaited<ReturnType<typeof lockAccountRow>>>();
  for (const accountId of unlockedTargets.accountIds) {
    lockedAccounts.set(accountId, await lockAccountRow({ accountId }));
  }

  // Gone when a concurrent undo of this batch committed first.
  const batch = unlockedBatch && (await ImportBatches.findOne({ where: { id: unlockedBatch.id }, lock: true }));
  assertImportFinished({ batch });
  const { effects, rows, trashedRows, mergedRows, absorbedEffects, accountIds } = await readUndoTargets({
    userId,
    stamp,
    batch,
  });
  const trashedIds = trashedRows.map((row) => row.id);

  if (rows.length === 0 && trashedIds.length === 0 && mergedRows.length === 0 && !batch) return null;

  // A sync or an edit between the two reads moved the batch onto an account this undo has not
  // locked. Locking it now would break the sorted order, so the undo rolls back and the user reruns it.
  const unlockedAccountIds = accountIds.filter((accountId) => !lockedAccounts.has(accountId));
  if (unlockedAccountIds.length > 0) {
    logger.info('[import batch undo] Refused: the batch moved onto an unlocked account', {
      userId,
      batchId,
      unlockedAccountIds,
    });
    throw new LockedError({ message: t({ key: 'common.serviceTemporarilyUnavailable' }) });
  }

  // The type comes from the locked row, not from the rows' creation-time `accountType`:
  // a link landing between this read and the reversal would desync a bank-owned balance.
  const bankAccountIds = new Set<string>();
  const seamAccountIds: string[] = [];
  for (const accountId of accountIds) {
    const account = lockedAccounts.get(accountId);
    if (!account || account.type === ACCOUNT_TYPES.system) continue;
    // The first sync's link absorb measures the gap from the rows present when it runs.
    if (isAwaitingFirstLinkSync({ account })) {
      logger.info('[import batch undo] Refused: first sync of a linked account is pending', { userId, batchId });
      throw new ValidationError({ message: t({ key: 'importExport.batchDeleteFirstSyncPending' }) });
    }
    bankAccountIds.add(accountId);
    if (getSeamStart({ account })) seamAccountIds.push(accountId);
  }

  // `deleteTransaction` cascade-deletes BOTH legs of a transfer unconditionally — a batch
  // row linked to a pre-existing manual transaction would silently destroy it too, uncounted.
  // Transfers created entirely within this batch (both legs present) are exempt: their
  // normal cascade-delete-together destroys nothing external.
  const transactionIds = rows.map((row) => row.id);
  const liveTwins = await findExternalTransferTwins({ legs: rows, trashed: false });
  const trashedTwins = await findExternalTransferTwins({ legs: trashedRows, trashed: true });
  // A bank twin can only be unlinked; the other twins are deleted when the caller opts in.
  const legsToUnlink = deleteLinkedTransfers
    ? [...liveTwins.legsWithBankTwin, ...trashedTwins.legsWithBankTwin]
    : [...liveTwins.legsWithTwin, ...trashedTwins.legsWithTwin];

  // A loan leg has no unlink path (see `unlinkTransferTransactions`) — the twin can
  // only go away by being deleted, which the caller hasn't opted into.
  if (legsToUnlink.some((row) => row.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan)) {
    throw new ValidationError({
      message: t({ key: 'importExport.batchDeleteLinkedLoanTransfer' }),
    });
  }

  // After every refusal check, so an undo that can never succeed is rejected inline
  // instead of being queued and failing in the worker.
  if (rows.length > maxRows) {
    throw new ImportBatchTooLargeError({ rowCount: rows.length });
  }

  if (legsToUnlink.length > 0) {
    // Unlink BOTH legs (mirrors `unlinkTransferTransactions`) so the surviving external
    // twin lands as a clean standalone row, not a two-leg transfer with no partner.
    // `access: 'unscoped-internal'` matches `deleteTransaction`'s own cascade branch — the
    // twin may belong to a different user on a shared account. No balance impact:
    // `updateTransactions` skips per-instance hooks and the money movement is unchanged.
    await updateTransactions({
      planned: 'exclude',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      values: { transferId: null, transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet },
      where: {
        transferId: { [Op.in]: [...new Set(legsToUnlink.map((row) => row.transferId!))] },
        [Op.or]: [{ deletedAt: null }, trashedWhere],
      },
      paranoid: false,
    });
  }

  if (mergedRows.length > 0) {
    await updateTransactions({
      planned: 'exclude',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      values: { externalData: literal(`"externalData" - 'manualMatch'`) },
      where: { id: { [Op.in]: mergedRows.map((row) => row.id) } },
      paranoid: false,
      hooks: false,
    });
  }

  return {
    batch,
    effects,
    rows,
    bankAccountIds,
    seamAccountIds,
    absorbedEffects,
    trashedIds,
    transactionIds,
    liveTwinIds: liveTwins.twinIds,
    trashedTwinIds: trashedTwins.twinIds,
  };
};

type UndoPlan = NonNullable<Awaited<ReturnType<typeof planUndo>>>;

const finishUndo = async ({
  userId,
  deleteLinkedTransfers = false,
  plan: {
    batch,
    effects,
    bankAccountIds,
    seamAccountIds,
    absorbedEffects,
    trashedIds,
    transactionIds,
    liveTwinIds,
    trashedTwinIds,
  },
}: {
  userId: number;
  deleteLinkedTransfers?: boolean;
  plan: UndoPlan;
}) => {
  const trashedToDestroy = [...trashedIds, ...(deleteLinkedTransfers ? trashedTwinIds : [])];
  await destroyTrashedRows({ transactionIds: trashedToDestroy });

  // Inline so a failed rebuild fails the undo; it re-derives a seam account's opening balance.
  for (const accountId of seamAccountIds) {
    await revalueBalanceHistory({ accountId });
  }

  // The bank owns a bank account's balance, so an absorb recorded while it was manual stays.
  for (const effect of absorbedEffects.filter(({ accountId }) => !bankAccountIds.has(accountId))) {
    await absorbBalanceAdjustment({
      userId,
      accountId: effect.accountId,
      amountDelta: effect.absorbedAmount.negate(),
    });
  }

  if (batch) {
    await batch.destroy();
  }

  // `bulkDelete`'s result omits cascade-deleted twins. Once it returns, every batch row
  // plus the opted-in twins is gone, so report the full list.
  const deletedIds = [...transactionIds, ...(deleteLinkedTransfers ? liveTwinIds : []), ...trashedToDestroy];
  return {
    deletedCount: deletedIds.length,
    deletedIds,
    createdAccountIds: effects.filter((effect) => effect.createdByImport).map((effect) => effect.accountId),
  };
};

const emptyUndo = () => ({ deletedCount: 0, deletedIds: [] as string[], createdAccountIds: [] as string[] });

/** Undoes the batch in one transaction, so a mid-run failure rolls everything back. */
const deleteImportBatchInTx = withTransaction(async (params: DeleteImportBatchParams) => {
  const plan = await planUndo(params);
  if (!plan) return emptyUndo();

  // One call: `bulkDelete` skips a cascade-deleted transfer twin only within the same call.
  if (plan.transactionIds.length > 0) {
    await bulkDelete({
      userId: params.userId,
      transactionIds: plan.transactionIds,
      maxCount: Infinity,
      permanent: true,
    });
  }
  return finishUndo({ ...params, plan });
});

/** True when a sync merged a bank row into this row or its transfer twin since the plan. */
const isMergedIntoBankRow = async ({ row }: { row: { id: string; transferId: string | null } }) => {
  const current = (await findTransactions({
    planned: 'include',
    access: 'unscoped-internal',
    balanceAdjustments: 'include',
    completeness: 'all',
    where: row.transferId ? { [Op.or]: [{ id: row.id }, { transferId: row.transferId }] } : { id: row.id },
    attributes: ['id', 'accountId', 'accountType', 'isPlanned', 'time', 'externalData'],
    raw: true,
  })) as unknown as (RowRuleRow & { accountId: string })[];
  if (current.length === 0) return false;
  return current.some(await loadIsBankRow({ rows: current }));
};

/**
 * Background path: every row is deleted in its own transaction. Each delete cascades an
 * UPDATE over the account's later `Balances` rows, and inside one transaction the dead row
 * versions pile up so every cascade gets slower. The closing pass is the one-transaction
 * undo over what is left, so its checks and reversals run against fresh, locked state.
 * Not atomic: an interrupted run leaves the batch partly deleted, and a rerun finishes it.
 */
const deleteImportBatchRowByRow = async (params: DeleteImportBatchParams) => {
  const plan = await withTransaction(planUndo)(params);
  if (!plan) return emptyUndo();

  const deletedTransferIds = new Set<string>();
  const leftToClosingPass = new Set<string>();
  for (const row of plan.rows) {
    if (row.transferId && deletedTransferIds.has(row.transferId)) continue;
    try {
      await bulkDelete({ userId: params.userId, transactionIds: [row.id], maxCount: Infinity, permanent: true });
    } catch (error) {
      // The closing pass re-plans a merged row under the account locks and keeps it for the bank.
      if (error instanceof ValidationError && (await isMergedIntoBankRow({ row }))) {
        logger.info('[import batch undo] Row merged with a bank row mid-run, left to the closing pass', {
          batchId: params.batchId,
          transactionId: row.id,
        });
        leftToClosingPass.add(row.id);
        continue;
      }
      // Already gone (e.g. removed by a co-user of a shared account): nothing left to delete.
      if (!(error instanceof NotFoundError)) throw error;
    }
    if (row.transferId) deletedTransferIds.add(row.transferId);
  }

  const closing = await deleteImportBatchInTx(params);
  // A twin a sync merged into mid-run was only unlinked, so it still exists.
  const keptTwinIds = new Set<string>(
    params.deleteLinkedTransfers && plan.liveTwinIds.length > 0
      ? (
          await findTransactions({
            planned: 'include',
            access: 'unscoped-internal',
            balanceAdjustments: 'include',
            completeness: 'all',
            paranoid: false,
            where: { id: { [Op.in]: plan.liveTwinIds } },
            attributes: ['id'],
          })
        ).map((twin) => twin.id)
      : [],
  );
  const deletedIds = [
    ...new Set([
      ...plan.transactionIds.filter((id) => !leftToClosingPass.has(id)),
      ...(params.deleteLinkedTransfers ? plan.liveTwinIds.filter((id) => !keptTwinIds.has(id)) : []),
      ...closing.deletedIds,
    ]),
  ];
  return { ...closing, deletedCount: deletedIds.length, deletedIds };
};

/**
 * Deletes an account the undone import created once no transaction of any kind is
 * left on it. An account that still holds rows, or is now bank-linked, is kept as is.
 */
const deleteCreatedAccountIfEmpty = withTransaction(
  async ({ userId, accountId }: { userId: number; accountId: string }): Promise<void> => {
    // FOR UPDATE blocks a transaction insert landing between the count and the delete.
    const account = await lockAccountRow({ accountId, userId });
    if (!account || account.type !== ACCOUNT_TYPES.system) return;

    // `paranoid: false`: the account delete cascades to soft-deleted rows too.
    const remaining = await countTransactions({
      planned: 'include',
      access: 'unscoped-internal',
      balanceAdjustments: 'include',
      where: { accountId },
      paranoid: false,
    });
    if (remaining > 0) return;

    await deleteAccountById({ id: accountId, userId });
  },
);

/**
 * Resolves every row stamped with this batch's `importDetails.batchId`, scoped to the
 * caller, then delegates to `bulkDelete` — balance recalculation, transfer-pair handling,
 * and refund unlinking all come from that same pipeline. The opening-balance absorbs the
 * import recorded in `ImportBatchAccountEffects` are then reversed.
 *
 * A batch with no `ImportBatches` row carries only its row stamps: its rows are deleted
 * and nothing is reversed.
 *
 * A batchId with no matching rows and no batch row is a no-op success, not a 404: it's
 * already deleted or belongs to another user, not a mistaken id to correct.
 *
 * Created accounts are removed AFTER the undo transaction commits, each in its own
 * transaction. `deleteAccountById` notifies share recipients as soon as it returns, and
 * a failed SQL statement inside the undo transaction would abort the whole undo.
 */
export const deleteImportBatch = async (params: DeleteImportBatchParams): Promise<DeleteImportBatchResponse> => {
  const undo = params.maxRows === Infinity ? deleteImportBatchRowByRow : deleteImportBatchInTx;
  const { createdAccountIds, ...result } = await undo(params);

  for (const accountId of createdAccountIds) {
    try {
      await deleteCreatedAccountIfEmpty({ userId: params.userId, accountId });
    } catch (error) {
      logger.error(
        { message: '[import batch undo] Failed to delete an account the batch created', error: error as Error },
        {
          code: 'IMPORT_BATCH_UNDO_ACCOUNT_DELETE_FAILED',
          userId: params.userId,
          batchId: params.batchId,
          accountId,
        },
      );
    }
  }

  return result;
};
