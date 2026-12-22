import { ACCOUNT_TYPES, type AccountExternalData, type LinkResidualTarget, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { ExchangeRateUnavailableError } from '@js/errors';
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import Balances from '@models/balances.model';
import { namespace } from '@models/connection';
import { findTransactions } from '@models/transactions-query';
import Transactions from '@models/transactions.model';
import { createBalanceAdjustmentTransaction } from '@services/accounts/balance-adjustment';
import { isLinkedToBank, lockAccountRow } from '@services/accounts/lock-account-row';
import {
  measureRefInitialBalanceAtBoundary,
  restampRefInitialBalance,
} from '@services/accounts/restamp-ref-initial-balance';
import { getLinkDayStart, getLinkedAt, getSeam, getSeamStart } from '@services/accounts/seam';
import { stampSeamBalance } from '@services/balances/revalue-balance-history.service';
import { writeBankBalanceWithHistory } from '@services/bank-data-providers/utils/write-bank-balance-with-history';
import { runInSavepoint } from '@services/common/run-in-savepoint';
import { withTransaction } from '@services/common/with-transaction';
import { startOfDay } from 'date-fns';
import { Op, QueryTypes } from 'sequelize';

type BalanceReconciliation = NonNullable<AccountExternalData['bankConnection']>['balanceReconciliation'];
type LinkResidualOutcome = Partial<Pick<BalanceReconciliation, 'absorbedResidual' | 'adjustmentTransactionId'>>;

/** `link`: manual rows typed after the link and dated from the link day on moved nothing. `unlink`: every row counts. */
type CountedRows = 'link' | 'unlink';

/** Σ signed live real rows, adjustments included; `before` keeps only rows dated before it. */
const sumSignedRealRows = async ({
  account,
  rows = 'link',
  before,
}: {
  account: Accounts;
  rows?: CountedRows;
  before?: Date;
}): Promise<Money> => {
  const linkDayStart = rows === 'link' ? getLinkDayStart({ externalData: account.externalData }) : null;
  const [row] = await Transactions.sequelize!.query<{ signedSum: string }>(
    `SELECT COALESCE(SUM(CASE WHEN "transactionType" = :incomeType THEN "amount" ELSE -"amount" END), 0) AS "signedSum"
     FROM real_transactions WHERE "accountId" = :accountId
     ${linkDayStart ? `AND NOT ("accountType" = :system AND "time" >= :linkDayStart AND "createdAt" > :linkedAt)` : ''}
     ${before ? `AND "time" < :before` : ''}`,
    {
      replacements: {
        accountId: account.id,
        incomeType: TRANSACTION_TYPES.income,
        system: ACCOUNT_TYPES.system,
        linkDayStart,
        linkedAt: getLinkedAt({ externalData: account.externalData }),
        before,
      },
      type: QueryTypes.SELECT,
      transaction: namespace.get('transaction'),
    },
  );
  return Money.fromDecimal(row?.signedSum ?? 0);
};

const hasPendingAbsorb = ({ row }: { row: Accounts | null }): boolean =>
  !!row?.externalData?.bankConnection?.balanceReconciliation?.pendingAbsorb;

const measureLinkGap = async ({ account }: { account: Accounts }): Promise<Money> =>
  account.currentBalance.subtract(account.initialBalance.add(await sumSignedRealRows({ account })));

/** The seam an unlink settles on: the stored one, or the link day a pending absorb stamps first. */
export const getSeamStartAtUnlink = ({ account }: { account: Accounts }): Date | null =>
  getSeamStart({ account }) ??
  (hasPendingAbsorb({ row: account }) && isLinkedToBank({ account })
    ? getLinkDayStart({ externalData: account.externalData })
    : null);

/**
 * Where an unlink puts its difference when the caller names no target. A seam account's past is right
 * already; without a seam the opening balance was the balance at connect, so the past is what is wrong.
 */
export const getDefaultUnlinkResidualTarget = ({ account }: { account: Accounts }): LinkResidualTarget =>
  getSeamStartAtUnlink({ account }) ? 'adjustment' : 'opening-balance';

/**
 * Live manual rows the bank balance never counted, newest first: dated from the seam on (any date
 * without one) and typed after the link. None on an account reconnected without a link day, whose
 * counted rows are unknown. Read before the unlink clears the seam.
 */
export const findUncountedManualRows = async ({ account }: { account: Accounts }) => {
  const from = getSeamStartAtUnlink({ account });
  if (!from && !account.externalData?.bankConnection && account.externalData?.connectionHistory) return [];
  const linkedAt = getLinkedAt({ externalData: account.externalData });
  return findTransactions({
    planned: 'exclude',
    access: 'unscoped-internal',
    balanceAdjustments: 'exclude',
    completeness: 'all',
    attributes: ['id', 'time', 'note', 'amount', 'refAmount', 'transactionType'],
    where: {
      accountId: account.id,
      accountType: ACCOUNT_TYPES.system,
      ...(from ? { time: { [Op.gte]: from } } : {}),
      ...(linkedAt ? { createdAt: { [Op.gt]: linkedAt } } : {}),
    },
    order: [
      ['time', 'DESC'],
      ['id', 'DESC'],
    ],
  });
};

type UncountedRow = Pick<Transactions, 'time' | 'amount' | 'refAmount' | 'transactionType'>;

/** What uncounted manual rows leave once `currentBalance` stays the bank's: −Σ their signed amounts. */
export const measureUncountedDifference = ({ rows }: { rows: UncountedRow[] }): Money =>
  rows.reduce(
    (sum, row) => (row.transactionType === TRANSACTION_TYPES.income ? sum.subtract(row.amount) : sum.add(row.amount)),
    Money.zero(),
  );

/**
 * The whole gap an unlink of `account` closes so that `initialBalance + Σ live real rows = currentBalance`,
 * read without writing. A seam or a pending absorb is measured as the unlink settles it first:
 * `clearSeam` re-derives `initialBalance = S − Σ rows before the seam`, and every absorb leaves
 * `initialBalance + Σ link-counted rows = currentBalance`.
 */
export const measureUnlinkDifference = async ({ account }: { account: Accounts }): Promise<Money> => {
  const allRows = await sumSignedRealRows({ account, rows: 'unlink' });
  const seam = getSeam({ account });
  if (seam) {
    const rowsBeforeSeam = await sumSignedRealRows({ account, rows: 'unlink', before: seam.seamStart });
    return account.currentBalance.subtract(seam.seamBalance.add(allRows).subtract(rowsBeforeSeam));
  }
  if (hasPendingAbsorb({ row: account }) && isLinkedToBank({ account })) {
    return (await sumSignedRealRows({ account })).subtract(allRows);
  }
  return account.currentBalance.subtract(account.initialBalance.add(allRows));
};

/**
 * Set by an unlink: every row counts, the target is the unlink's and an adjustment row is dated now.
 * `splitBankGap`: no seam at unlink, so `initialBalance` still holds the balance at connect. Only
 * the uncounted rows' difference goes to the target; the rest is the bank's own history.
 */
interface UnlinkResidual {
  residualTarget: LinkResidualTarget;
  uncountedRows: UncountedRow[];
  splitBankGap: boolean;
}

/**
 * Restores `initialBalance + Σsigned(tx) = currentBalance` after a post-link
 * sync force-wrote the bank balance. The bank owns `currentBalance`, so the
 * residual goes where the link's `residualTarget` says: into the opening
 * balance (the default), or into one balance-adjustment row dated at the link.
 */
export const absorbLinkResidual = withTransaction(
  async ({
    accountId,
    userId,
    unlink,
  }: {
    accountId: string;
    userId: number;
    unlink?: UnlinkResidual;
  }): Promise<LinkResidualOutcome> => {
    const sequelizeTx = namespace.get('transaction');

    // Lock before summing: a concurrent sync blocks on this row lock, so summing
    // first would pair a pre-sync ledger sum with a post-sync currentBalance and
    // absorb the concurrent delta into the opening balance.
    const account = await lockAccountRow({ accountId, userId, noKey: true });
    if (!account) {
      logger.error(
        {
          message: 'Account missing when absorbing the post-link balance residual',
          error: new Error(`Accounts.findOne returned null for accountId=${accountId}`),
        },
        { code: 'ACCOUNT_LINK_RESIDUAL_ACCOUNT_MISSED', accountId, userId },
      );
      return {};
    }

    let initialBalanceBefore = account.initialBalance;
    let identityGap = unlink ? await measureUnlinkDifference({ account }) : await measureLinkGap({ account });

    if (unlink?.splitBankGap) {
      const uncountedDifference = measureUncountedDifference({ rows: unlink.uncountedRows });
      const bankPart = identityGap.subtract(uncountedDifference);
      if (!bankPart.isZero()) {
        // Stored days already hold the bank's figures: set the base-currency stamp without the restamp cascade.
        initialBalanceBefore = initialBalanceBefore.add(bankPart);
        const refInitialBalance = await measureRefInitialBalanceAtBoundary({
          account,
          initialBalance: initialBalanceBefore,
        });
        await Accounts.update(
          { initialBalance: initialBalanceBefore, refInitialBalance },
          { where: { id: accountId, userId } },
        );
      }
      identityGap = uncountedDifference;
    }
    if (identityGap.isZero()) return {};

    const bankConnection = account.externalData?.bankConnection;
    const residualTarget = unlink ? unlink.residualTarget : bankConnection?.balanceReconciliation.residualTarget;
    const adjustmentTime = unlink ? new Date() : bankConnection && new Date(bankConnection.linkedAt);
    if (adjustmentTime && residualTarget === 'adjustment') {
      const adjustment = await createBalanceAdjustmentTransaction({
        userId,
        accountId,
        amountDelta: identityGap,
        time: adjustmentTime,
      });

      // A queued absorb can run a day after the last bank write, and on a manual account the adjustment's
      // hooks move the balance. Re-read: an instance still holding the pinned value would skip the save.
      const adjusted = await Accounts.findOne({ where: { id: accountId, userId }, transaction: sequelizeTx });
      await writeBankBalanceWithHistory({ account: adjusted ?? account, balance: account.currentBalance });

      logger.info('Recorded post-link balance residual as a balance adjustment', {
        accountId,
        userId,
        unlink: !!unlink,
        identityGap: identityGap.toNumber(),
        residualTarget,
        adjustmentTransactionId: adjustment.id,
      });

      return { adjustmentTransactionId: adjustment.id };
    }

    const initialBalanceAfter = initialBalanceBefore.add(identityGap);
    await Accounts.update({ initialBalance: initialBalanceAfter }, { where: { id: accountId, userId } });

    // A failed restamp would pair the moved opening balance with a stale
    // base-currency stamp; throw so the whole absorb rolls back.
    const restampOutcome = await restampRefInitialBalance({ accountId, allowProviderAccount: true });
    if (restampOutcome === 'failed') {
      throw new ExchangeRateUnavailableError({
        message:
          'Failed to restate the opening balance in the base currency; the link was not applied. Please try again.',
      });
    }

    // The restamp shifted every stored day by the gap, but bank days after an uncounted
    // manual row already held the bank's figure: from each such row's day on, take it back out,
    // summed per day so thousands of rows cost one cascade per day.
    const todayStart = startOfDay(new Date());
    const signedByDay = new Map<number, Money>();
    for (const row of unlink?.uncountedRows ?? []) {
      const day = startOfDay(new Date(row.time)).getTime();
      if (day >= todayStart.getTime()) continue;
      const signed = row.transactionType === TRANSACTION_TYPES.income ? row.refAmount : row.refAmount.negate();
      signedByDay.set(day, (signedByDay.get(day) ?? Money.zero()).add(signed));
    }
    for (const [day, amount] of signedByDay) {
      await Balances.updateBalanceIncremental({ accountId, date: new Date(day), amount });
    }

    // The restamp cascade shifts every Balances row, including today's, which the
    // sync pinned to the bank's authoritative balance. Re-pin it from the
    // post-restamp row.
    const restamped = await Accounts.findOne({ where: { id: accountId, userId }, transaction: sequelizeTx });
    if (restamped) {
      await Balances.setTodayRowToSpot({ account: restamped });
    } else {
      logger.error(
        {
          message: 'Account re-read after restampRefInitialBalance missed; the current-day balance row stays cascaded',
          error: new Error(`Accounts.findOne returned null for accountId=${accountId}`),
        },
        { code: 'ACCOUNT_LINK_RESIDUAL_REREAD_MISSED', accountId, userId },
      );
    }

    logger.info('Absorbed post-link balance residual into the opening balance', {
      accountId,
      userId,
      unlink: !!unlink,
      identityGap: identityGap.toNumber(),
      residualTarget,
      initialBalanceBefore: initialBalanceBefore.toNumber(),
      initialBalanceAfter: initialBalanceAfter.toNumber(),
    });

    return { absorbedResidual: identityGap.toNumber() };
  },
);

/**
 * Moves only the native opening balance so `initialBalance + Σ signed real rows = currentBalance`.
 * The base-currency stamp stays as it was; the nightly sweep restates it once a rate exists.
 */
const absorbIntoNativeOpeningBalance = async ({
  accountId,
  userId,
  unlink,
}: {
  accountId: string;
  userId: number;
  unlink?: UnlinkResidual;
}): Promise<LinkResidualOutcome> => {
  const account = await lockAccountRow({ accountId, userId, noKey: true });
  if (!account) return {};

  const gap = unlink ? await measureUnlinkDifference({ account }) : await measureLinkGap({ account });
  if (gap.isZero()) return {};

  await Accounts.update({ initialBalance: account.initialBalance.add(gap) }, { where: { id: accountId, userId } });
  return { absorbedResidual: gap.toNumber() };
};

/**
 * `absorbLinkResidual`, except that without an exchange rate it moves only the native opening balance,
 * also when the link asked for an adjustment row, which the log names.
 */
export const absorbLinkResidualWithRateFallback = async ({
  accountId,
  userId,
  residualTarget,
  unlink,
}: {
  accountId: string;
  userId: number;
  residualTarget?: LinkResidualTarget;
  unlink?: UnlinkResidual;
}): Promise<LinkResidualOutcome> => {
  try {
    return await runInSavepoint(() => absorbLinkResidual({ accountId, userId, unlink }));
  } catch (error) {
    if (!(error instanceof ExchangeRateUnavailableError)) throw error;
    logger.error(
      { message: 'Link absorb had no exchange rate; moved only the native opening balance', error },
      {
        code: 'LINK_ABSORB_RATE_FALLBACK',
        accountId,
        userId,
        requestedResidualTarget: unlink?.residualTarget ?? residualTarget,
        unlink: !!unlink,
      },
    );
    return absorbIntoNativeOpeningBalance({ accountId, userId, unlink });
  }
};

/**
 * Runs the absorb linking deferred via `pendingAbsorb`, stamps S and clears the marker; a no-op
 * returning null without the marker. Without a rate only the native opening balance moves; any
 * other failure propagates to the caller's transaction.
 */
export const runPendingLinkAbsorb = withTransaction(
  async ({ accountId, userId }: { accountId: string; userId: number }): Promise<LinkResidualOutcome | null> => {
    // Every sync calls this, so the row lock is taken only once the marker is seen.
    if (!hasPendingAbsorb({ row: await Accounts.findOne({ where: { id: accountId, userId } }) })) return null;

    // Locked so an unlink racing the queued sync either commits first and is seen here, or waits.
    const account = await lockAccountRow({ accountId, userId, noKey: true });
    if (!hasPendingAbsorb({ row: account }) || !isLinkedToBank({ account })) return null;

    const outcome = await absorbLinkResidualWithRateFallback({
      accountId,
      userId,
      residualTarget: account?.externalData?.bankConnection?.balanceReconciliation?.residualTarget,
    });
    await stampSeamBalance({ accountId });

    // Re-read: the absorb rewrote the account behind this instance.
    const fresh = await Accounts.findOne({ where: { id: accountId, userId } });
    const freshExternalData = fresh?.externalData ?? {};
    const freshConnectionMeta = freshExternalData.bankConnection;
    if (!fresh || !freshConnectionMeta) return outcome;

    await fresh.update({
      externalData: {
        ...freshExternalData,
        bankConnection: {
          ...freshConnectionMeta,
          balanceReconciliation: {
            ...freshConnectionMeta.balanceReconciliation,
            pendingAbsorb: false,
            ...outcome,
          },
        },
      },
    });

    return outcome;
  },
);
