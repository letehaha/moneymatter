import { ACCOUNT_TYPES, type AccountExternalData, type RecordId, TRANSACTION_TYPES, asCents } from '@bt/shared/types';
import { getCurrencyDecimals, roundToCurrency } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { dateOnlyToInstant, toUtcDateString, toZonedDateString } from '@common/utils/date';
import { t } from '@i18n/index';
import { NotFoundError, ValidationError } from '@js/errors';
import { trackBankFirstSyncCompleted } from '@js/utils/posthog';
import Accounts from '@models/accounts.model';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import { connection } from '@models/connection';
import { findTransactions } from '@models/transactions-query';
import { isLinkedToBank, lockAccountRow } from '@services/accounts/lock-account-row';
import { type BalanceHistoryRebuildBlocker, getBalanceHistoryRebuildBlocker, getSeam } from '@services/accounts/seam';
import {
  forgetSeamAccount,
  lockAccountHistory,
  rebuildPreSeamHistoryImpl,
} from '@services/balances/revalue-balance-history.service';
import { resolveDailyClosingBalances } from '@services/bank-data-providers/enablebanking/utils/daily-closing-balance';
import {
  getBookingDate,
  getRawTransactionStatus,
  isPreBookingStatus,
  parseBookingDay,
} from '@services/bank-data-providers/enablebanking/utils/transaction-metadata';
import { getAccountSyncStatus, isActiveSync } from '@services/bank-data-providers/sync/sync-status-tracker';
import { getAnalyticsProvider } from '@services/bank-data-providers/utils/analytics-provider';
import { mergeAccountExternalData } from '@services/bank-data-providers/utils/merge-account-external-data';
import { runAfterCommit } from '@services/common/run-after-commit';
import { withTransaction } from '@services/common/with-transaction';
import { getUserTimezone } from '@services/user-settings/get-user-timezone';
import { format } from 'date-fns';
import { Op, QueryTypes, Sequelize } from 'sequelize';

type BalanceHistory = NonNullable<AccountExternalData['balanceHistory']>;
interface HistorySeam {
  startsOn: string;
  seamBalance: Money;
}

const dayStart = ({ startsOn }: { startsOn: string }) => new Date(`${startsOn}T00:00:00.000Z`);
/** Banks send `booking_date` with or without a time part; null when it does not parse. */
const bookingDayKey = ({ bookingDate }: { bookingDate: string | null }) => {
  const day = bookingDate ? parseBookingDay({ bookingDate }) : null;
  return day && format(day, 'yyyy-MM-dd');
};
export const signed = ({ amount, transactionType }: { amount: Money; transactionType: TRANSACTION_TYPES }) =>
  transactionType === TRANSACTION_TYPES.income ? amount : amount.negate();

/** Σ signed live bank rows with `time` from `from` on; `upTo` keeps those until its `moment` or exactly at `dateOnlyTime`. */
const sumBankRows = async ({
  accountId,
  from,
  upTo,
}: {
  accountId: string;
  from: Date;
  upTo?: { moment: Date; dateOnlyTime: Date };
}) => {
  const [row] = (await connection.sequelize.query(
    `SELECT COALESCE(SUM(CASE WHEN "transactionType" = :income THEN "amount" ELSE -"amount" END), 0) AS "signedSum"
       FROM real_transactions
      WHERE "accountId" = :accountId AND "accountType" <> :system AND "time" >= :from
      ${upTo ? `AND ("time" <= :moment OR "time" = :dateOnlyTime)` : ''}`,
    {
      type: QueryTypes.SELECT,
      replacements: { accountId, from, ...upTo, income: TRANSACTION_TYPES.income, system: ACCOUNT_TYPES.system },
    },
  )) as { signedSum: string }[];
  return Money.fromDecimal(row?.signedSum ?? 0);
};

/** Each Monobank row carries the balance after it, so the earliest one (trashed too) gives the start of its day. */
const findMonobankSeam = async ({ accountId }: { accountId: string }): Promise<HistorySeam | null> => {
  const [row] = (await connection.sequelize.query(
    `-- planned-ok: filters isPlanned itself, and must see trashed rows too
     SELECT "time", "amount", "transactionType", "externalData"->>'balance' AS "balance"
       FROM "Transactions"
      WHERE "accountId" = :accountId AND "accountType" = :monobank AND "isPlanned" = false
        AND "externalData"->>'balance' IS NOT NULL
      ORDER BY "time", "createdAt"
      LIMIT 1`,
    { type: QueryTypes.SELECT, replacements: { accountId, monobank: ACCOUNT_TYPES.monobank } },
  )) as { time: Date; amount: string; transactionType: TRANSACTION_TYPES; balance: string }[];
  if (!row) return null;

  return {
    startsOn: toUtcDateString(new Date(row.time)),
    seamBalance: Money.fromCents(asCents(Number(row.balance))).subtract(
      signed({ amount: Money.fromDecimal(row.amount), transactionType: row.transactionType }),
    ),
  };
};

/**
 * The earliest booking day whose closing balance resolves. The ladder closes by booking date while
 * the rebuild splits rows by `time`, so rows on the other side of the day by `time` move S back.
 */
const findClosingSeam = async ({ account }: { account: Accounts }): Promise<HistorySeam | null> => {
  const rows = await findTransactions({
    planned: 'exclude',
    access: 'unscoped-internal',
    balanceAdjustments: 'include',
    completeness: 'all',
    where: {
      accountId: account.id,
      accountType: { [Op.ne]: ACCOUNT_TYPES.system },
      [Op.and]: [Sequelize.where(Sequelize.literal(`"externalData"->>'bookingDate'`), { [Op.ne]: null })],
    },
  });
  const decimals = await getCurrencyDecimals({ userId: account.userId, code: account.currencyCode });
  const earliest = [...resolveDailyClosingBalances({ rows, decimals }).closings].find(([bookingDate]) =>
    bookingDayKey({ bookingDate }),
  );
  if (!earliest) return null;

  const [earliestBookingDate, { balance }] = earliest;
  const startsOn = bookingDayKey({ bookingDate: earliestBookingDate })!;
  const start = dayStart({ startsOn });
  let seamBalance = balance;
  for (const row of rows) {
    if (isPreBookingStatus({ status: getRawTransactionStatus({ externalData: row.externalData }) })) continue;
    const bookingDate = bookingDayKey({ bookingDate: getBookingDate({ externalData: row.externalData }) });
    if (!bookingDate) continue;
    const isBeforeStartByTime = new Date(row.time) < start;
    if (bookingDate <= startsOn && !isBeforeStartByTime) seamBalance = seamBalance.subtract(signed(row));
    if (bookingDate > startsOn && isBeforeStartByTime) seamBalance = seamBalance.add(signed(row));
  }
  return { startsOn, seamBalance };
};

/**
 * The start of the connect day. Valid once only: the rebuild overwrites `initialBalance`, which
 * holds the connect balance until then.
 */
const connectDaySeam = async ({
  account,
  history,
}: {
  account: Accounts;
  history: BalanceHistory;
}): Promise<HistorySeam> => {
  const connectedAt = new Date(history.connectedAt);
  const startsOn = toUtcDateString(connectedAt);
  const from = dayStart({ startsOn });
  const timezone = await getUserTimezone({ userId: account.userId });
  // The connect balance holds the day's date-only rows, yet their stored time can be later than the connect.
  // ponytail: a row synced under another timezone setting has another time and is missed; store a date-only flag if it matters.
  const dateOnlyTime = dateOnlyToInstant({ day: toZonedDateString({ date: connectedAt, timezone }), timezone });
  const seamBalance = history.connectBalanceReported
    ? account.initialBalance.subtract(
        await sumBankRows({ accountId: account.id, from, upTo: { moment: connectedAt, dateOnlyTime } }),
      )
    : account.currentBalance.subtract(await sumBankRows({ accountId: account.id, from }));
  return { startsOn, seamBalance };
};

const chooseSeam = async ({ account, history }: { account: Accounts; history: BalanceHistory }) => {
  const connectDay = toUtcDateString(new Date(history.connectedAt));
  const bankSeam =
    account.type === ACCOUNT_TYPES.monobank
      ? await findMonobankSeam({ accountId: account.id })
      : account.type === ACCOUNT_TYPES.enableBanking
        ? await findClosingSeam({ account })
        : null;
  return bankSeam && bankSeam.startsOn <= connectDay ? bankSeam : connectDaySeam({ account, history });
};

/**
 * A first stamp only while `startsOn` is null: the connect-day formula reads the connect balance from
 * `initialBalance`, which the rebuild overwrites. A Monobank seam moves back when older rows arrive.
 */
const wantsStamp = ({ account }: { account: Accounts }): boolean =>
  isLinkedToBank({ account }) &&
  !!account.externalData?.balanceHistory &&
  !account.externalData.bankConnection &&
  (account.externalData.balanceHistory.startsOn === null ||
    (!!getSeam({ account }) && account.type === ACCOUNT_TYPES.monobank));

const writeSeam = async ({
  account,
  history,
  seam,
}: {
  account: Accounts;
  history: BalanceHistory;
  seam: HistorySeam;
}) => {
  const seamBalance = await roundToCurrency({
    money: seam.seamBalance,
    userId: account.userId,
    currencyCode: account.currencyCode,
    mode: 'half-up',
  });
  await Accounts.update({ seamBalance }, { where: { id: account.id } });
  await mergeAccountExternalData({
    accountId: account.id,
    patch: { balanceHistory: { ...history, startsOn: seam.startsOn } },
  });
  forgetSeamAccount({ accountId: account.id });
  await rebuildPreSeamHistoryImpl({ accountId: account.id });
};

/**
 * Gives a bank-created account its seam once it has synced, and rebuilds the days before it. Every
 * sync calls this, so the row lock is taken only once the account is seen to need it.
 * Returns the account when this was its first stamp.
 */
const stampSeam = withTransaction(async ({ accountId }: { accountId: string }): Promise<Accounts | null> => {
  const unlocked = await Accounts.findByPk(accountId);
  if (!unlocked || !wantsStamp({ account: unlocked })) return null;

  // Locked so an unlink racing the sync either commits first and is seen here, or waits.
  const account = await lockAccountRow({ accountId, noKey: true });
  if (!account || !wantsStamp({ account })) return null;
  const history = account.externalData!.balanceHistory!;

  if (history.startsOn === null) {
    await writeSeam({ account, history, seam: await chooseSeam({ account, history }) });
    return account;
  }

  const current = getSeam({ account })!;

  const earlier = await findMonobankSeam({ accountId });
  const currentDay = toUtcDateString(current.seamStart);
  if (!earlier || earlier.startsOn >= currentDay || earlier.startsOn > toUtcDateString(new Date(history.connectedAt)))
    return null;

  // The old rebuild left derived rows on days now owned by the bank. A day with a Monobank row
  // already holds the bank's figure; the rest forward-fill from the previous bank day.
  await lockAccountHistory({ accountId });
  await connection.sequelize.query(
    `-- planned-ok: a real Monobank row marks a bank-owned day, trashed ones included
     DELETE FROM "Balances" b
      WHERE b."accountId" = :accountId AND b."date" >= :fromDay AND b."date" < :beforeDay
        AND NOT EXISTS (
          SELECT 1 FROM "Transactions" t
           WHERE t."accountId" = b."accountId" AND t."accountType" = :monobank AND t."isPlanned" = false
             AND to_char(t."time" AT TIME ZONE 'UTC', 'YYYY-MM-DD') = to_char(b."date", 'YYYY-MM-DD'))`,
    { replacements: { accountId, fromDay: earlier.startsOn, beforeDay: currentDay, monobank: ACCOUNT_TYPES.monobank } },
  );
  await writeSeam({ account, history, seam: earlier });
  return null;
});

/** For syncs only: the first stamp after connecting means the account's first synced data is in. */
export const stampBankHistorySeam = async ({ accountId }: { accountId: string }): Promise<void> => {
  const account = await stampSeam({ accountId });
  if (!account) return;

  const bankConnection = await BankDataProviderConnections.findByPk(account.bankDataProviderConnectionId!);
  if (!bankConnection) return;
  // A rolled-back sync stamps again on the next run.
  await runAfterCommit({
    fn: () =>
      trackBankFirstSyncCompleted({
        userId: account.userId,
        provider: getAnalyticsProvider({ connection: bankConnection }),
      }),
  });
};

const BLOCKER_MESSAGE_KEYS: Record<BalanceHistoryRebuildBlocker, string> = {
  'not-bank-account': 'accounts.rebuildBalanceHistory.notBankAccount',
  'has-seam': 'accounts.rebuildBalanceHistory.alreadyRebuilt',
  'linked-by-user': 'accounts.rebuildBalanceHistory.linkedAccount',
  'awaiting-first-sync': 'accounts.rebuildBalanceHistory.awaitingFirstSync',
  reconnected: 'accounts.rebuildBalanceHistory.reconnectedAccount',
};

/** The moment the account was created: the Accounts hook writes its first Balances row then. */
const findConnectedAt = async ({ accountId }: { accountId: string }): Promise<Date | null> => {
  const [row] = (await connection.sequelize.query(
    `SELECT MIN("createdAt") AS "createdAt" FROM "Balances" WHERE "accountId" = :accountId`,
    { type: QueryTypes.SELECT, replacements: { accountId } },
  )) as { createdAt: Date | null }[];
  return row?.createdAt ? new Date(row.createdAt) : null;
};

/** Gives an existing bank-created account the seam a new one gets from its first sync. */
export const rebuildBalanceHistory = withTransaction(
  async ({ accountId, userId }: { accountId: string; userId: number }): Promise<Accounts> => {
    const account = await lockAccountRow({ accountId, userId, noKey: true });
    if (!account) {
      throw new NotFoundError({ message: t({ key: 'errors.accountIdNotFound', variables: { accountId } }) });
    }

    const blocker = getBalanceHistoryRebuildBlocker({ account });
    if (blocker) throw new ValidationError({ message: t({ key: BLOCKER_MESSAGE_KEYS[blocker] }) });

    const syncStatus = await getAccountSyncStatus(accountId as RecordId);
    if (syncStatus && isActiveSync({ status: syncStatus.status })) {
      throw new ValidationError({ message: t({ key: 'accounts.rebuildBalanceHistory.syncRunning' }) });
    }

    const connectedAt = await findConnectedAt({ accountId });
    if (!connectedAt) {
      throw new ValidationError({ message: t({ key: 'accounts.rebuildBalanceHistory.noHistory' }) });
    }

    await mergeAccountExternalData({
      accountId,
      patch: {
        balanceHistory: {
          startsOn: null,
          connectedAt: connectedAt.toISOString(),
          connectBalanceReported: !account.initialBalance.isZero(),
        } satisfies BalanceHistory,
      },
    });
    await stampSeam({ accountId });

    return (await Accounts.findByPk(accountId))!;
  },
);
