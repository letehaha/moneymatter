import {
  ACCOUNT_TYPES,
  type ForecastItemSource,
  PLANNED_MATCH_WINDOW_DAYS,
  type RecordId,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { toZonedDateString, zonedDayEnd, zonedDayStart } from '@common/utils/date';
import Accounts from '@models/accounts.model';
import Categories from '@models/categories.model';
import { connection } from '@models/connection';
import { findTransactions } from '@models/transactions-query';
import { getSeam, getSeamStart } from '@services/accounts/seam';
import { getLoanOccurrences } from '@services/loans/get-loan-occurrences.service';
import {
  convertOccurrences,
  findPendingPlannedIds,
  getRecurringOccurrences,
} from '@services/subscriptions/recurring-occurrences';
import { subDays } from 'date-fns';
import { Op, QueryTypes } from 'sequelize';

import type { ForecastItem } from './forecast-engine';

type PendingForecastItem = ForecastItem & { cause: ForecastItemSource & { name: string | null } };

export interface AccountForecastInputs {
  account: Accounts;
  decimals: number;
  /** `currentBalance` in minor units. */
  anchor: number;
  posted: ForecastItem[];
  pending: PendingForecastItem[];
}

const signedMinor = ({
  amount,
  transactionType,
  decimals,
}: {
  amount: Money;
  transactionType: TRANSACTION_TYPES;
  decimals: number;
}): number => {
  const minor = amount.toMinorUnits({ decimals });
  return transactionType === TRANSACTION_TYPES.income ? minor : -minor;
};

const SIGNED_AMOUNT = `CASE WHEN "transactionType" = :income THEN "amount" ELSE -"amount" END`;

interface PostedDayRow {
  day: string;
  signedSum: string;
  /** The part of `signedSum` dated from the seam on; zero without a seam. */
  signedSumFromSeam: string;
}

/**
 * Signed sum of the account's real rows per local day, from the start of `from` on. A manual row on a
 * bank account never moves its balance from the seam on, or at all without a seam, so it is left out.
 * ponytail: one query per account; fold into one query with a per-account seam VALUES join if it gets slow.
 */
const loadPostedSums = async ({ account, from, timezone }: { account: Accounts; from: string; timezone: string }) =>
  (await connection.sequelize.query(
    `SELECT to_char("time" AT TIME ZONE :timezone, 'YYYY-MM-DD') AS "day",
            SUM(${SIGNED_AMOUNT}) AS "signedSum",
            COALESCE(SUM(${SIGNED_AMOUNT}) FILTER (WHERE "time" >= :seamStart), 0) AS "signedSumFromSeam"
       FROM real_transactions
      WHERE "accountId" = :accountId AND "time" >= :start
        ${account.type === ACCOUNT_TYPES.system ? '' : 'AND ("accountType" <> :system OR "time" < :seamStart)'}
      GROUP BY 1`,
    {
      type: QueryTypes.SELECT,
      replacements: {
        accountId: account.id,
        timezone,
        start: zonedDayStart({ day: from, timezone }),
        income: TRANSACTION_TYPES.income,
        system: ACCOUNT_TYPES.system,
        seamStart: getSeamStart({ account }),
      },
    },
  )) as PostedDayRow[];

/**
 * The jump between the seam balance and the balance the bank's rows leave at the seam, as one item on
 * the seam's local day, so earlier days derive from the seam balance. None when `from` is after that day.
 */
const seamJump = ({
  account,
  rows,
  from,
  timezone,
  decimals,
}: {
  account: Accounts;
  rows: PostedDayRow[];
  from: string;
  timezone: string;
  decimals: number;
}): ForecastItem[] => {
  const seam = getSeam({ account });
  if (!seam) return [];
  const day = toZonedDateString({ date: seam.seamStart, timezone });
  if (day < from) return [];

  const bankBalanceAtSeam = rows.reduce(
    (balance, row) => balance.subtract(Money.fromDecimal(row.signedSumFromSeam)),
    account.currentBalance,
  );
  return [{ day, minor: bankBalanceAtSeam.subtract(seam.seamBalance).toMinorUnits({ decimals }) }];
};

/** Pending plans whose match window is still open, up to the end of `to`. */
const loadPendingPlans = ({
  userId,
  accountIds,
  to,
  timezone,
}: {
  userId: number;
  accountIds: RecordId[];
  to: string;
  timezone: string;
}) =>
  findTransactions({
    planned: 'only',
    access: { creator: userId },
    balanceAdjustments: 'exclude',
    transfers: 'include',
    completeness: 'all',
    where: {
      accountId: { [Op.in]: accountIds },
      time: { [Op.gte]: subDays(new Date(), PLANNED_MATCH_WINDOW_DAYS), [Op.lte]: zonedDayEnd({ day: to, timezone }) },
    },
    attributes: ['id', 'accountId', 'time', 'amount', 'transactionType', 'note'],
    include: [{ model: Categories, attributes: ['name'] }],
    order: [
      ['time', 'ASC'],
      ['id', 'ASC'],
    ],
  });

/** Loan payments and recurring payments tied to no account, from today through `to`, in `quoteCode` at `decimals`. */
export const loadAccountlessItems = async ({
  userId,
  to,
  today,
  timezone,
  quoteCode,
  decimals,
}: {
  userId: number;
  to: string;
  today: string;
  timezone: string;
  quoteCode: string;
  decimals: number;
}): Promise<ForecastItem[]> => {
  if (to <= today) return [];
  const coveringPlannedIds = await findPendingPlannedIds({ userId });
  const [occurrences, loanOccurrences] = await Promise.all([
    getRecurringOccurrences({ userId, to, timezone, coveringPlannedIds }),
    getLoanOccurrences({ userId, to, timezone }),
  ]);
  const converted = await convertOccurrences({
    userId,
    timezone,
    quoteCode,
    occurrences: [...occurrences.filter((occurrence) => occurrence.accountId === null), ...loanOccurrences],
  });
  return converted.map(({ date, refAmount, transactionType }) => ({
    day: date,
    minor: signedMinor({ amount: refAmount, transactionType, decimals }),
  }));
};

/**
 * Per account: the anchor, real rows and the seam jump from `from` on, pending plans, and recurring
 * payments from today through `to`, each in the account's currency at its decimals.
 */
export const loadForecastInputs = async ({
  userId,
  accounts,
  from,
  to,
  today,
  timezone,
}: {
  userId: number;
  accounts: Accounts[];
  from: string;
  to: string;
  /** The current local day in `timezone`. */
  today: string;
  timezone: string;
}): Promise<AccountForecastInputs[]> => {
  if (!accounts.length) return [];

  const endsAfterToday = to > today;
  const accountIds = accounts.map((account) => account.id);

  const [decimalsList, postedByAccount, plans, coveringPlannedIds] = await Promise.all([
    Promise.all(accounts.map((account) => getCurrencyDecimals({ userId: account.userId, code: account.currencyCode }))),
    Promise.all(accounts.map((account) => loadPostedSums({ account, from, timezone }))),
    endsAfterToday ? loadPendingPlans({ userId, accountIds, to, timezone }) : [],
    endsAfterToday ? findPendingPlannedIds({ userId }) : [],
  ]);

  const occurrences = endsAfterToday ? await getRecurringOccurrences({ userId, to, timezone, coveringPlannedIds }) : [];
  const occurrencesByAccount = await Promise.all(
    accounts.map((account) =>
      convertOccurrences({
        userId,
        timezone,
        quoteCode: account.currencyCode,
        occurrences: occurrences.filter((occurrence) => occurrence.accountId === account.id),
      }),
    ),
  );

  return accounts.map((account, index) => {
    const decimals = decimalsList[index]!;
    const rows = postedByAccount[index]!;
    const posted = rows.map((row) => ({
      day: row.day,
      minor: Money.fromDecimal(row.signedSum).toMinorUnits({ decimals }),
    }));

    const pendingPlans = plans
      .filter((plan) => plan.accountId === account.id)
      .map(
        (plan): PendingForecastItem => ({
          day: toZonedDateString({ date: plan.time, timezone }),
          minor: signedMinor({ amount: plan.amount, transactionType: plan.transactionType, decimals }),
          cause: { kind: 'planned', transactionId: plan.id, name: plan.note?.trim() || plan.category?.name || null },
        }),
      );
    const pendingOccurrences = occurrencesByAccount[index]!.map(
      ({ date, refAmount, transactionType, subscriptionId, name }): PendingForecastItem => ({
        day: date,
        minor: signedMinor({ amount: refAmount, transactionType, decimals }),
        cause: { kind: 'recurring', subscriptionId, name: name || null },
      }),
    );

    return {
      account,
      decimals,
      anchor: account.currentBalance.toMinorUnits({ decimals }),
      posted: [...posted, ...seamJump({ account, rows, from, timezone, decimals })],
      pending: [...pendingPlans, ...pendingOccurrences],
    };
  });
};
