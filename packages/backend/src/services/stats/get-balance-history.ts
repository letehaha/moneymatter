import { ACCOUNT_CATEGORIES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import * as Accounts from '@models/accounts.model';
import * as Balances from '@models/balances.model';
import { connection } from '@models/connection';
import LoanDetails from '@models/loan-details.model';
import { getAccessibleAccountIdsForUser } from '@services/sharing/auth/get-accessible-account-ids.service';
import { format } from 'date-fns';
import { Op, QueryTypes, WhereOptions } from 'sequelize';

import { getWhereConditionForTime } from './utils';

interface AccountCategoryFilter {
  /** Exclude these categories from the result. Mutually exclusive with `only`. */
  exclude?: readonly ACCOUNT_CATEGORIES[];
  /** Include only these categories. Mutually exclusive with `exclude`. */
  only?: readonly ACCOUNT_CATEGORIES[];
}

/**
 * Balance row fetched without model hydration — a deliberate exception to the
 * "no raw on Money queries" rule: Balances has one row per account per day,
 * so per-row Sequelize instances dominate dashboard-load memory.
 * `amount` is integer minor units at the base currency's decimals: the DECIMAL column arrives
 * as a string and `toMinorRow` converts it once per row right after the query.
 */
interface BalanceHistoryRow {
  date: string | Date;
  amount: number;
  accountId: string;
}

/** Balance row as the database returns it: `amount` is the DECIMAL column's exact string. */
type RawBalanceRow = Omit<BalanceHistoryRow, 'amount'> & { amount: string };

const toMinorRow = <T extends { amount: string }>({
  row,
  decimals,
}: {
  row: T;
  decimals: number;
}): Omit<T, 'amount'> & { amount: number } => ({
  ...row,
  amount: Money.fromDecimal(row.amount).toMinorUnits({ decimals }),
});

/**
 * The account set a balance read runs over. Every caller states it and there is no default,
 * because the two answer different questions and the wrong one is a wrong number rather than
 * an error.
 *
 * - `'accessible'` — the caller's own accounts plus those shared with them. What the balance
 *   surfaces report, since the account list and the transaction list already show them.
 * - `'owned'` — the caller's own accounts only. What the net-worth surfaces measure: a shared
 *   account is someone else's asset, and the portfolio, vehicle and venture components of net
 *   worth are owner-scoped regardless, so mixing the two would put two scopes on one chart.
 */
export type AccountScope = 'accessible' | 'owned';

interface AccountSelection {
  /** Narrows the `owned` scope to these accounts. */
  accountIds?: string[];
  /** Keeps accounts flagged `excludeFromStats`, for reads about specific accounts rather than totals. */
  ignoreExcludeFromStats?: boolean;
}

async function buildAccountWhere({
  userId,
  accountScope,
  categoryFilter,
  accountIds,
  ignoreExcludeFromStats = false,
}: {
  userId: number;
  accountScope: AccountScope;
  categoryFilter?: AccountCategoryFilter;
} & AccountSelection): Promise<WhereOptions> {
  const where: Record<string, unknown> =
    accountScope === 'accessible'
      ? { id: { [Op.in]: await getAccessibleAccountIdsForUser({ userId }) } }
      : { userId, ...(accountIds && { id: { [Op.in]: accountIds } }) };
  if (!ignoreExcludeFromStats) where.excludeFromStats = false;
  if (categoryFilter?.only?.length) {
    where.accountCategory = { [Op.in]: categoryFilter.only };
  } else if (categoryFilter?.exclude?.length) {
    where.accountCategory = { [Op.notIn]: categoryFilter.exclude };
  }
  return where;
}

/**
 * Day key of every balance series here: the UTC calendar day of the value.
 */
export const toBalanceDateKey = toUtcDateString;

type BalanceRowsAccounts =
  | ({
      accountScope: AccountScope;
      categoryFilter?: AccountCategoryFilter;
      resolvedAccountIds?: never;
    } & AccountSelection)
  | {
      /** Account ids the caller already resolved: skips the `Accounts` read. */
      resolvedAccountIds: string[];
      accountScope?: never;
      categoryFilter?: never;
      accountIds?: never;
      ignoreExcludeFromStats?: never;
    };

/**
 * Fetches the balance rows for the selected accounts within a specified date range.
 * An account with no row dated on "from" also gets its latest earlier balance as a row
 * dated "from". An account with no row in the range and none before "from" gets its
 * earliest balance after "to" instead, dated "from" (or "to" when "from" is absent).
 */
export const getBalanceHistoryRows = async ({
  userId,
  from,
  to,
  decimals,
  timezone,
  ...selection
}: {
  userId: number;
  from?: string;
  to?: string;
  decimals: number;
  /**
   * The user's zone. A "to" on their today also takes each account's latest row up to the server's
   * today, so evening entries count; entries dated the user's tomorrow fold in with them.
   */
  timezone?: string;
} & BalanceRowsAccounts): Promise<BalanceHistoryRow[]> => {
  const allAccountIds = selection.resolvedAccountIds
    ? selection.resolvedAccountIds
    : (
        (await Accounts.default.findAll({
          where: await buildAccountWhere({ userId, ...selection }),
          attributes: ['id'],
          raw: true,
        })) as { id: string }[]
      ).map((acc) => acc.id);

  if (!allAccountIds.length) return [];

  // Rows are keyed by the server's calendar day, which runs ahead of a user west of it in the evening.
  const serverToday = format(new Date(), 'yyyy-MM-dd');
  const toKey = to ? toBalanceDateKey(to) : undefined;
  const foldTo =
    toKey && timezone && serverToday > toKey && toKey >= toZonedDateString({ date: new Date(), timezone })
      ? toKey
      : undefined;
  const readTo = foldTo ? serverToday : to;

  let balancesInRange = (await Balances.default.findAll({
    where: {
      accountId: { [Op.in]: allAccountIds },
      ...getWhereConditionForTime({ from, to: readTo, columnName: 'date' }),
    },
    // `accountId` as secondary sort to make ties deterministic across query
    // plans. Without it, Postgres returns same-date rows in whatever order
    // the chosen access path produces.
    order: [
      ['date', 'ASC'],
      ['accountId', 'ASC'],
    ],
    attributes: ['date', 'amount', 'accountId'],
    raw: true,
  })) as unknown as RawBalanceRow[];
  if (foldTo) {
    const lastOnTo = new Map<string, RawBalanceRow>();
    for (const row of balancesInRange) {
      if (toBalanceDateKey(row.date) >= foldTo) lastOnTo.set(row.accountId, row);
    }
    balancesInRange = balancesInRange.filter(
      (row) => toBalanceDateKey(row.date) < foldTo || lastOnTo.get(row.accountId) === row,
    );
    for (const row of lastOnTo.values()) row.date = foldTo;
  }

  let data = balancesInRange.map((row) => toMinorRow({ row, decimals }));

  const accountIdsWithRecordsInRange = new Set(balancesInRange.map((b) => b.accountId));
  const accountIdsWithNoRecords = allAccountIds.filter((id) => !accountIdsWithRecordsInRange.has(id));

  // Balances rows are sparse, so an account without a row on `from` is seeded there with its
  // latest pre-range balance; unseeded, its first in-range value would back-fill earlier days.
  // `toBalanceDateKey(from)` is the day the range query's lower bound resolves to.
  if (from || (accountIdsWithNoRecords.length && to)) {
    const fromKey = from ? toBalanceDateKey(from) : undefined;
    const accountIdsOnFrom = new Set(
      balancesInRange.filter((b) => toBalanceDateKey(b.date) === fromKey).map((b) => b.accountId),
    );
    const accountIdsMissingOnFrom = fromKey ? allAccountIds.filter((id) => !accountIdsOnFrom.has(id)) : [];

    const [latestBalancesBeforeFrom, earliestBalancesAfterTo] = await Promise.all([
      accountIdsMissingOnFrom.length
        ? (connection.sequelize.query(
            `
            SELECT b."accountId", b."amount"
              FROM unnest(ARRAY[:accountIds]::uuid[]) AS a(id)
             CROSS JOIN LATERAL (
               SELECT "accountId", "amount"
                 FROM "Balances"
                WHERE "accountId" = a.id AND "date" < :from
                ORDER BY "date" DESC
                LIMIT 1
             ) b
            `,
            { type: QueryTypes.SELECT, replacements: { accountIds: accountIdsMissingOnFrom, from: fromKey } },
          ) as Promise<Pick<RawBalanceRow, 'accountId' | 'amount'>[]>)
        : Promise.resolve<Pick<RawBalanceRow, 'accountId' | 'amount'>[]>([]),
      readTo && accountIdsWithNoRecords.length
        ? (connection.sequelize.query(
            `
            SELECT b."accountId", b."amount"
              FROM unnest(ARRAY[:accountIds]::uuid[]) AS a(id)
             CROSS JOIN LATERAL (
               SELECT "accountId", "amount"
                 FROM "Balances"
                WHERE "accountId" = a.id AND "date" > :to
                ORDER BY "date" ASC
                LIMIT 1
             ) b
            `,
            {
              type: QueryTypes.SELECT,
              replacements: { accountIds: accountIdsWithNoRecords, to: toBalanceDateKey(readTo) },
            },
          ) as Promise<Pick<RawBalanceRow, 'accountId' | 'amount'>[]>)
        : Promise.resolve<Pick<RawBalanceRow, 'accountId' | 'amount'>[]>([]),
    ]);

    const overrideDate = new Date(from ?? to ?? new Date());
    const latestBalances: BalanceHistoryRow[] = latestBalancesBeforeFrom.map((b) => ({
      ...toMinorRow({ row: b, decimals }),
      date: overrideDate,
    }));
    const seededAccountIds = new Set(latestBalancesBeforeFrom.map((b) => b.accountId));

    // Accounts with no in-range and no pre-range row take their earliest post-range balance.
    for (const b of earliestBalancesAfterTo) {
      if (seededAccountIds.has(b.accountId)) continue;
      latestBalances.push({ ...toMinorRow({ row: b, decimals }), date: overrideDate });
    }

    // Combine results — same `(date, accountId)` order as the main query so
    // the merged stream stays deterministic.
    data = [...data, ...latestBalances].toSorted((a, b) => {
      const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
      if (dateDiff !== 0) return dateDiff;
      return a.accountId.localeCompare(b.accountId);
    });
  }

  return data;
};

/**
 * Retrieves the balances for all the accounts for a user within a specified date range.
 * Accounts without a record on "from" are seeded there — see `getBalanceHistoryRows`.
 *
 * @param {Object} params - The parameters for fetching balances.
 * @param {number} params.userId - The ID of the user for whom balances are to be fetched.
 * @param {AccountScope} params.accountScope - Account set the read runs over — see `AccountScope`.
 * @param {string} [params.from] - The start date (inclusive) of the date range in 'yyyy-mm-dd' format.
 * @param {string} [params.to] - The end date (inclusive) of the date range in 'yyyy-mm-dd' format.
 * @param {number} params.decimals - Decimals of the base currency: the scale the rows are summed at.
 * @returns {Promise<Balances.default[]>} - A promise that resolves to an array of balance records.
 * @throws {Error} - Throws an error if the database query fails.
 *
 * @example
 * const balances = await getBalanceHistory({ userId: 1, accountScope: 'accessible', from: '2023-01-01', to: '2023-12-31', decimals: 2 });
 */
export const getBalanceHistory = async ({
  userId,
  accountScope,
  from,
  to,
  categoryFilter,
  decimals,
  timezone,
}: {
  userId: number;
  accountScope: AccountScope;
  from?: string;
  to?: string;
  categoryFilter?: AccountCategoryFilter;
  decimals: number;
  timezone?: string;
}): Promise<Balances.default[]> => {
  const rows = await getBalanceHistoryRows({ userId, accountScope, from, to, categoryFilter, decimals, timezone });

  // Plain objects (not Sequelize instances) with Money amounts — the stats serializer only reads
  // `date`, `amount`, `accountId`.
  return rows.map(
    (row) =>
      ({
        date: row.date,
        amount: Money.fromMinorUnits({ value: row.amount, decimals }),
        accountId: row.accountId,
      }) as unknown as Balances.default,
  );
};

/**
 * Loan account id -> first day (yyyy-MM-dd) its debt counts; non-loan accounts have no entry.
 * Capped at the balance anchor: a startDate after it must not hide stored balances and payments.
 */
export const getLoanDebtStartByAccount = async ({
  rows,
}: {
  rows: Pick<BalanceHistoryRow, 'accountId'>[];
}): Promise<Map<string, string>> => {
  const accountIds = [...new Set(rows.map((row) => row.accountId))];
  if (!accountIds.length) return new Map();

  const loans = await LoanDetails.findAll({
    where: { accountId: { [Op.in]: accountIds } },
    attributes: ['accountId', 'startDate', 'balanceAnchorDate'],
  });

  return new Map(
    loans.map((loan) => [
      loan.accountId,
      loan.startDate < loan.balanceAnchorDate ? loan.startDate : loan.balanceAnchorDate,
    ]),
  );
};

/**
 * Only loan-category accounts own a `LoanDetails` row: it is created with the loan account and
 * a loan's category cannot change.
 */
const selectionMayHoldLoans = ({ categoryFilter }: { categoryFilter?: AccountCategoryFilter }): boolean => {
  if (categoryFilter?.only?.length) return categoryFilter.only.includes(ACCOUNT_CATEGORIES.loan);
  if (categoryFilter?.exclude?.length) return !categoryFilter.exclude.includes(ACCOUNT_CATEGORIES.loan);
  return true;
};

const getSelectionDebtStartByAccount = ({
  rows,
  categoryFilter,
}: {
  rows: Pick<BalanceHistoryRow, 'accountId'>[];
  categoryFilter?: AccountCategoryFilter;
}): Promise<Map<string, string>> =>
  selectionMayHoldLoans({ categoryFilter }) ? getLoanDebtStartByAccount({ rows }) : Promise.resolve(new Map());

interface AggregatedBalanceHistoryItem {
  date: string;
  amount: number;
}

interface BalanceFillRow {
  dateStr: string;
  minor: number;
}

interface BalanceFillIndex {
  /** accountId -> its rows ascending by day (same-day rows in input order), in first-appearance order. */
  rowsByAccount: Map<string, BalanceFillRow[]>;
  /** The dates to emit, ascending. */
  dates: string[];
  /** First day of the filled range. Rows before it never carry into it. */
  rangeStart: string;
}

const compareFillRows = (a: BalanceFillRow, b: BalanceFillRow): number => a.dateStr.localeCompare(b.dateStr);

/**
 * Groups the rows per account and resolves the dates to emit: `targetDates` when given,
 * else every day from `from` (or the earliest row) to `to` (or the latest row).
 */
function buildBalanceFillIndex({
  data,
  from,
  to,
  targetDates,
}: {
  data: BalanceHistoryRow[];
  from?: string;
  to?: string;
  targetDates?: string[];
}): BalanceFillIndex {
  const rowsByAccount = new Map<string, BalanceFillRow[]>();
  let minDateStr = '';
  let maxDateStr = '';
  for (const item of data) {
    const row = { dateStr: toBalanceDateKey(item.date), minor: item.amount };
    const rows = rowsByAccount.get(item.accountId);
    if (rows) rows.push(row);
    else rowsByAccount.set(item.accountId, [row]);

    if (!minDateStr || row.dateStr < minDateStr) minDateStr = row.dateStr;
    if (!maxDateStr || row.dateStr > maxDateStr) maxDateStr = row.dateStr;
  }

  for (const rows of rowsByAccount.values()) {
    if (rows.some((row, i) => i > 0 && row.dateStr < rows[i - 1]!.dateStr)) rows.sort(compareFillRows);
  }

  const firstDate = from ? new Date(from) : new Date(minDateStr);
  const rangeStart = toBalanceDateKey(firstDate);

  if (targetDates) return { rowsByAccount, dates: targetDates, rangeStart };

  const lastDate = to ? new Date(to) : new Date(maxDateStr);
  const dates: string[] = [];
  // oxlint-disable-next-line no-unmodified-loop-condition -- dt is mutated via setUTCDate()
  for (let dt = new Date(firstDate); dt <= lastDate; dt.setUTCDate(dt.getUTCDate() + 1)) {
    dates.push(toBalanceDateKey(dt));
  }

  return { rowsByAccount, dates, rangeStart };
}

/**
 * One account's minor units on each of `dates`: the latest row on or before the date,
 * the opening/earliest value for dates before the account's first row, and 0 for days before
 * `debtStart` while the carried value keeps advancing so the debt appears on `debtStart`.
 *
 * `openingMinor` back-fills the dates STRICTLY BEFORE the account's earliest
 * record. Loans pass their `initialBalance` here (the outstanding as-of the
 * anchor date) so a payoff dated on the anchor day — which folds the anchor-day
 * row toward zero — can't retroactively rewrite the outstanding shown on earlier
 * days. The earliest record's own date always keeps its real value.
 */
function fillAccountDays({
  rows,
  dates,
  rangeStart,
  openingMinor,
  debtStart,
}: {
  rows: BalanceFillRow[];
  dates: string[];
  rangeStart: string;
  openingMinor: number | undefined;
  debtStart: string | undefined;
}): number[] {
  const earliest = rows[0]!;
  const beforeEarliestMinor = openingMinor ?? earliest.minor;

  let next = 0;
  while (next < rows.length && rows[next]!.dateStr < rangeStart) next += 1;

  let currentMinor = 0;
  return dates.map((date) => {
    if (date < earliest.dateStr) {
      currentMinor = beforeEarliestMinor;
    } else {
      while (next < rows.length && rows[next]!.dateStr <= date) {
        currentMinor = rows[next]!.minor;
        next += 1;
      }
    }
    return debtStart && date < debtStart ? 0 : currentMinor;
  });
}

/**
 * Gap-fill raw balance rows into a per-account daily series over the range:
 * each account's earliest value back-fills prior dates (or `openingMinorByAccount`
 * when provided), and known values carry forward across dates with no rows.
 * Days before an account's `debtStartByAccount` day read 0.
 * Keyed `accountId → yyyy-MM-dd → minor units`. Every account present carries a value
 * for every date in the range, or for every `targetDates` entry when given.
 */
export function fillPerAccountBalanceSeries({
  data,
  from,
  to,
  targetDates,
  openingMinorByAccount,
  debtStartByAccount,
}: {
  data: BalanceHistoryRow[];
  from?: string;
  to?: string;
  /** Ascending `yyyy-MM-dd` days to emit instead of every day; each reads as in the daily fill. */
  targetDates?: string[];
  openingMinorByAccount?: Map<string, number>;
  debtStartByAccount?: Map<string, string>;
}): Record<string, Record<string, number>> {
  if (!data || data.length === 0) {
    return {};
  }

  const { rowsByAccount, dates, rangeStart } = buildBalanceFillIndex({ data, from, to, targetDates });

  const seriesByAccount: Record<string, Record<string, number>> = {};

  for (const [accountId, rows] of rowsByAccount) {
    const values = fillAccountDays({
      rows,
      dates,
      rangeStart,
      openingMinor: openingMinorByAccount?.get(accountId),
      debtStart: debtStartByAccount?.get(accountId),
    });
    const series: Record<string, number> = {};
    dates.forEach((date, i) => {
      series[date] = values[i]!;
    });
    seriesByAccount[accountId] = series;
  }

  return seriesByAccount;
}

/**
 * Aggregates balance trend data by filling gaps and summing all accounts per date.
 */
export function aggregateBalanceTrendData({
  data,
  from,
  to,
  targetDates,
  openingMinorByAccount,
  debtStartByAccount,
}: {
  data: BalanceHistoryRow[];
  from?: string;
  to?: string;
  /** Ascending `yyyy-MM-dd` days to emit instead of every day; each reads as in the daily fill. */
  targetDates?: string[];
  openingMinorByAccount?: Map<string, number>;
  debtStartByAccount: Map<string, string>;
}): AggregatedBalanceHistoryItem[] {
  if (!data || data.length === 0) {
    return [];
  }

  const { rowsByAccount, dates, rangeStart } = buildBalanceFillIndex({ data, from, to, targetDates });

  const totals: number[] = dates.map(() => 0);

  for (const [accountId, rows] of rowsByAccount) {
    const values = fillAccountDays({
      rows,
      dates,
      rangeStart,
      openingMinor: openingMinorByAccount?.get(accountId),
      debtStart: debtStartByAccount.get(accountId),
    });
    values.forEach((minor, i) => {
      totals[i]! += minor;
    });
  }

  return dates.map((date, i) => ({ date, amount: totals[i]! }));
}

/**
 * Retrieves aggregated balance history for all user's accounts within a specified date range.
 * This version aggregates all accounts by date and fills gaps, providing the data ready for frontend consumption.
 *
 * @param {Object} params - The parameters for fetching aggregated balances.
 * @param {number} params.userId - The ID of the user for whom balances are to be fetched.
 * @param {AccountScope} params.accountScope - Account set the read runs over — see `AccountScope`.
 * @param {string} [params.from] - The start date (inclusive) of the date range in 'yyyy-mm-dd' format.
 * @param {string} [params.to] - The end date (inclusive) of the date range in 'yyyy-mm-dd' format.
 * @param {number} params.decimals - Decimals of the base currency: the scale the amounts are summed at.
 * @returns {Promise<AggregatedBalanceHistoryItem[]>} - A promise that resolves to an array of aggregated balance records.
 */
export const getAggregatedBalanceHistory = async ({
  userId,
  accountScope,
  from,
  to,
  targetDates,
  categoryFilter,
  decimals,
  timezone,
}: {
  userId: number;
  accountScope: AccountScope;
  from: string;
  to: string;
  /** Ascending `yyyy-MM-dd` days to emit instead of every day in `[from, to]`. */
  targetDates?: string[];
  categoryFilter?: AccountCategoryFilter;
  /** Decimals of the base currency: the scale the amounts are summed at. */
  decimals: number;
  timezone?: string;
}): Promise<AggregatedBalanceHistoryItem[]> => {
  const rawBalanceHistory = await getBalanceHistoryRows({
    userId,
    accountScope,
    from,
    to,
    categoryFilter,
    decimals,
    timezone,
  });

  const debtStartByAccount = await getSelectionDebtStartByAccount({ rows: rawBalanceHistory, categoryFilter });

  return aggregateBalanceTrendData({ data: rawBalanceHistory, from, to, targetDates, debtStartByAccount });
};

/**
 * Per-account daily balance series over the range, gap-filled with the same
 * carry-forward/back-fill rules as `getAggregatedBalanceHistory` but WITHOUT the
 * cross-account summation, for callers that read each account individually.
 * Keyed `accountId → yyyy-MM-dd → minor units`; empty object when no balance data.
 */
export const getPerAccountBalanceHistory = async ({
  userId,
  accountScope,
  from,
  to,
  accountIds,
  ignoreExcludeFromStats,
  decimals,
}: {
  userId: number;
  accountScope: AccountScope;
  from: string;
  to: string;
  /** Decimals of the base currency: the scale the amounts are summed at. */
  decimals: number;
} & AccountSelection): Promise<Record<string, Record<string, number>>> => {
  const rawBalanceHistory = await getBalanceHistoryRows({
    userId,
    accountScope,
    from,
    to,
    accountIds,
    ignoreExcludeFromStats,
    decimals,
  });

  const debtStartByAccount = await getLoanDebtStartByAccount({ rows: rawBalanceHistory });

  return fillPerAccountBalanceSeries({ data: rawBalanceHistory, from, to, debtStartByAccount });
};
