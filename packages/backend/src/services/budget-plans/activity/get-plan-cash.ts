import { type MinorUnits, RecordId } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { logger } from '@js/utils/logger';
import BudgetPlans from '@models/budget-plans.model';
import { connection } from '@models/connection';
import { getBaseCurrency } from '@models/users-currencies.model';
import { buildRateForDay } from '@services/balances/revalue-balance-history.service';
import { toDayKey } from '@services/exchange-rates/build-daily-pair-rate-resolver';
import { getCreditLimitMinorByAccount } from '@services/stats/get-credit-limit-adjustment';
import { getUserSettings } from '@services/user-settings/get-user-settings';
import { QueryTypes } from 'sequelize';

import { localMidnight, utcInstant } from '../date-ranges';

/** Money columns and SUMs arrive from the raw query as DECIMAL strings in major units. */
interface CashRow {
  accountId: RecordId;
  currencyCode: string;
  nativeLimit: string;
  nativeOpening: string;
  opening: string;
  closing: string;
  nativeFlowOpening: string;
  flowOpening: string;
  income: string;
  spending: string;
}

const decimalToMinor = ({ value, decimals }: { value: string; decimals: number }): number =>
  Money.fromDecimal(value).toMinorUnits({ decimals });

/**
 * Base-currency minor units at `decimals` (converted from the DECIMAL columns at the query boundary) held in the plan's accounts just before the `opening` and
 * `closing` days start ('yyyy-MM-dd', in `timezone`): the current balance minus every
 * transaction from then on, a card net of its credit limit when the user's
 * include-credit-limits setting is on. A foreign account's
 * opening is valued at the opening day's rate, so a later rate move shows as drift.
 *
 * ponytail: every attached account counts as attached since the epoch; an
 * `attachedAt` column is the upgrade once attaching mid-plan must add inflow.
 */
export const getPlanCash = async ({
  plan,
  opening,
  closing,
  flowFrom = closing,
  decimals,
  timezone,
}: {
  plan: BudgetPlans;
  opening: string;
  closing: string;
  /** Day the cash-flow breakdown starts, inclusive. Defaults to an empty range. */
  flowFrom?: string;
  /** The plan currency's decimals, which is the base currency's. */
  decimals: number;
  timezone: string;
}) => {
  const openingAt = localMidnight({ param: 'opening' });
  const closingAt = localMidnight({ param: 'closing' });
  const flowFromAt = localMidnight({ param: 'flowFrom' });
  const [limits, baseCurrency, rows] = await Promise.all([
    getUserSettings({ userId: plan.userId }).then((settings) =>
      settings.includeCreditLimitInStats
        ? getCreditLimitMinorByAccount({ userId: plan.userId, accountScope: 'owned', decimals })
        : new Map<RecordId, MinorUnits>(),
    ),
    getBaseCurrency({ userId: plan.userId }),
    connection.sequelize.query(
      `
      WITH plan_accounts AS (
        SELECT a.id, a."currencyCode", a."creditLimit", a."currentBalance", a."refCurrentBalance"
        FROM "BudgetPlanAccounts" pa
        JOIN "Accounts" a ON a.id = pa."accountId" AND a."excludeFromStats" = false AND a."userId" = :ownerId
        WHERE pa."planId" = :planId
      ), signed AS (
        SELECT t."accountId", t."time",
               CASE WHEN t."transactionType" = 'income' THEN t."refAmount" ELSE -t."refAmount" END AS "ref",
               CASE WHEN t."transactionType" = 'income' THEN t."amount" ELSE -t."amount" END AS "native",
               CASE WHEN t."time" >= ${flowFromAt} AND t."time" < ${closingAt} THEN
                 CASE WHEN t."externalData" @> '{"balanceAdjustment": true}'::jsonb OR (t."transferId" IS NOT NULL AND EXISTS (
                   SELECT 1 FROM real_transactions peer
                   JOIN plan_accounts pa ON pa.id = peer."accountId"
                   WHERE peer."transferId" = t."transferId" AND peer.id <> t.id
                     AND peer."time" >= ${flowFromAt} AND peer."time" < ${closingAt}
                 )) THEN 'other' ELSE t."transactionType"::text END
               END AS "flowType"
        FROM real_transactions t
        JOIN plan_accounts a ON a.id = t."accountId"
        WHERE t."time" >= LEAST(${openingAt}, ${closingAt}, ${flowFromAt})
      )
      SELECT a.id AS "accountId", a."currencyCode", a."creditLimit" AS "nativeLimit",
             a."currentBalance" - COALESCE(SUM(s."native") FILTER (WHERE s."time" >= ${openingAt}), 0) AS "nativeOpening",
             a."refCurrentBalance" - COALESCE(SUM(s."ref") FILTER (WHERE s."time" >= ${openingAt}), 0) AS "opening",
             a."refCurrentBalance" - COALESCE(SUM(s."ref") FILTER (WHERE s."time" >= ${closingAt}), 0) AS "closing",
             a."currentBalance" - COALESCE(SUM(s."native") FILTER (WHERE s."time" >= ${flowFromAt}), 0) AS "nativeFlowOpening",
             a."refCurrentBalance" - COALESCE(SUM(s."ref") FILTER (WHERE s."time" >= ${flowFromAt}), 0) AS "flowOpening",
             COALESCE(SUM(s."ref") FILTER (WHERE s."flowType" = 'income'), 0) AS "income",
             COALESCE(SUM(-s."ref") FILTER (WHERE s."flowType" = 'expense'), 0) AS "spending"
      FROM plan_accounts a
      LEFT JOIN signed s ON s."accountId" = a.id
      GROUP BY a.id, a."currencyCode", a."creditLimit", a."currentBalance", a."refCurrentBalance"
      `,
      {
        type: QueryTypes.SELECT,
        replacements: {
          planId: plan.id,
          ownerId: plan.userId,
          opening,
          closing,
          flowFrom,
          timezone,
        },
      },
    ) as Promise<CashRow[]>,
  ]);

  const valueOpening = async ({
    row,
    date,
    nativeAmount,
    refAmount,
  }: {
    row: CashRow;
    date: string;
    nativeAmount: string;
    refAmount: string;
  }) => {
    if (row.currencyCode === baseCurrency?.currencyCode)
      return decimalToMinor({ value: refAmount, decimals }) - (limits.get(row.accountId) ?? 0);

    // The rate Balances revalue uses for the day; it reads stored rates only, never a provider.
    const openingDate = utcInstant({ date });
    const rateForDay = await buildRateForDay({
      account: { id: row.accountId, userId: plan.userId, currencyCode: row.currencyCode },
      baseCurrencyCode: baseCurrency!.currencyCode,
      from: openingDate,
      to: openingDate,
    });
    const rate = rateForDay?.(toDayKey(openingDate)) ?? null;
    if (rate === null) {
      logger.warn('[Budget plans] No stored rate for an opening balance, using the current-rate value', {
        planId: plan.id,
        accountId: row.accountId,
        currency: row.currencyCode,
      });
      return decimalToMinor({ value: refAmount, decimals }) - (limits.get(row.accountId) ?? 0);
    }

    // The native figure stays a decimal through the rate and is rounded once, to the base minor unit:
    // rounding it to the base scale first would lose value (USD 0.60 at 100 JPY/USD is 60 JPY, not 100).
    const nativeLimit = limits.has(row.accountId) ? Money.fromDecimal(row.nativeLimit) : Money.zero();
    return Money.fromDecimal(nativeAmount)
      .subtract(nativeLimit)
      .multiply(rate)
      .roundHalfEven(decimals)
      .toMinorUnits({ decimals });
  };

  const closingBalance = rows.reduce(
    (sum, row) => sum + decimalToMinor({ value: row.closing, decimals }) - (limits.get(row.accountId) ?? 0),
    0,
  );
  const openingBalance = ({ date }: { date: string }) =>
    Promise.all(
      rows.map((row) =>
        valueOpening({
          row,
          date,
          nativeAmount: date === opening ? row.nativeOpening : row.nativeFlowOpening,
          refAmount: date === opening ? row.opening : row.flowOpening,
        }),
      ),
    ).then((amounts) => amounts.reduce((sum, minor) => sum + minor, 0));

  const poolOpening = openingBalance({ date: opening });
  const [openingCash, flowOpeningCash] = await Promise.all([
    poolOpening,
    flowFrom === opening ? poolOpening : flowFrom === closing ? closingBalance : openingBalance({ date: flowFrom }),
  ]);

  const flowTotals = rows.reduce(
    (total, row) => ({
      income: total.income + decimalToMinor({ value: row.income, decimals }),
      spending: total.spending + decimalToMinor({ value: row.spending, decimals }),
    }),
    { income: 0, spending: 0 },
  );
  return {
    opening: openingCash,
    closing: closingBalance,
    flow: { opening: flowOpeningCash, ...flowTotals },
  };
};
