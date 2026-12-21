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
import { getSeamStart } from '@services/accounts/seam';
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

/**
 * Signed sum of the account's real rows per local day, from the start of `from` on. A manual row on a
 * bank account never moves its balance from the seam on, or at all without a seam, so it is left out.
 * ponytail: one query per account; fold into one query with a per-account seam VALUES join if it gets slow.
 */
const loadPostedSums = async ({ account, from, timezone }: { account: Accounts; from: string; timezone: string }) =>
  (await connection.sequelize.query(
    `SELECT to_char("time" AT TIME ZONE :timezone, 'YYYY-MM-DD') AS "day",
            SUM(CASE WHEN "transactionType" = :income THEN "amount" ELSE -"amount" END) AS "signedSum"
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
  )) as { day: string; signedSum: string }[];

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

/**
 * Per account: the anchor, real rows from `from` on, pending plans, and recurring payments from
 * today through `to`, each in the account's currency at its decimals.
 */
export const loadForecastInputs = async ({
  userId,
  accounts,
  from,
  to,
  timezone,
}: {
  userId: number;
  accounts: Accounts[];
  from: string;
  to: string;
  timezone: string;
}): Promise<AccountForecastInputs[]> => {
  if (!accounts.length) return [];

  const today = toZonedDateString({ date: new Date(), timezone });
  const endsAfterToday = to > today;
  const accountIds = accounts.map((account) => account.id);
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const [decimalsList, postedByAccount, plans, coveringPlannedIds] = await Promise.all([
    Promise.all(accounts.map((account) => getCurrencyDecimals({ userId: account.userId, code: account.currencyCode }))),
    Promise.all(accounts.map((account) => loadPostedSums({ account, from, timezone }))),
    endsAfterToday ? loadPendingPlans({ userId, accountIds, to, timezone }) : [],
    endsAfterToday ? findPendingPlannedIds({ userId }) : [],
  ]);

  const occurrences = (
    endsAfterToday ? await getRecurringOccurrences({ userId, to, timezone, coveringPlannedIds }) : []
  ).flatMap((occurrence) => {
    const account = occurrence.accountId === null ? undefined : accountById.get(occurrence.accountId);
    return account ? [{ occurrence, quoteCode: account.currencyCode }] : [];
  });
  const convertedOccurrences = (
    await Promise.all(
      [...new Set(occurrences.map(({ quoteCode }) => quoteCode))].map((quoteCode) =>
        convertOccurrences({
          userId,
          timezone,
          quoteCode,
          occurrences: occurrences.filter((item) => item.quoteCode === quoteCode).map(({ occurrence }) => occurrence),
        }),
      ),
    )
  ).flat();

  return accounts.map((account, index) => {
    const decimals = decimalsList[index]!;
    const posted = postedByAccount[index]!.map((row) => ({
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
    const pendingOccurrences = convertedOccurrences
      .filter((occurrence) => occurrence.accountId === account.id)
      .map(
        (occurrence): PendingForecastItem => ({
          day: occurrence.date,
          minor: signedMinor({ amount: occurrence.refAmount, transactionType: occurrence.transactionType, decimals }),
          cause: { kind: 'recurring', subscriptionId: occurrence.subscriptionId, name: occurrence.name || null },
        }),
      );

    return {
      account,
      decimals,
      anchor: account.currentBalance.toMinorUnits({ decimals }),
      posted,
      pending: [...pendingPlans, ...pendingOccurrences],
    };
  });
};
