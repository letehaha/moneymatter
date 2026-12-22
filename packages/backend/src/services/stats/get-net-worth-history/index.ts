import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_CATEGORIES_BY_NET_WORTH_MODE,
  MAX_NET_WORTH_HISTORY_BUCKETS,
  type LoanCollateralKind,
  type NetWorthHistoryDegraded,
  type NetWorthHistoryGranularity,
  type NetWorthHistoryUnpricedSecurity,
  asMinorUnits,
  getAccountCategoryMeta,
  getLoanCollateralKind,
} from '@bt/shared/types';
import { t } from '@i18n/index';
import { UnexpectedError, ValidationError } from '@js/errors';
import { logger } from '@js/utils';
import Accounts from '@models/accounts.model';
import LoanDetails from '@models/loan-details.model';
import type UsersCurrencies from '@models/users-currencies.model';
import { withTransaction } from '@services/common/with-transaction';
import { calculateVehiclesBalanceHistory } from '@services/stats/calculate-vehicles-balance-history';
import { calculateVentureBalanceHistory } from '@services/stats/calculate-venture-balance-history';
import {
  fillPerAccountBalanceSeries,
  getBalanceHistoryRows,
  getLoanDebtStartByAccount,
  toBalanceDateKey,
} from '@services/stats/get-balance-history';
import { nettedCreditLimitMinorByAccount } from '@services/stats/get-credit-limit-adjustment';
import { generatePeriodBuckets } from '@services/stats/utils';
import { format } from 'date-fns';
import { Op } from 'sequelize';

import { type AccountBalanceAtSnapshot, assembleNetWorthPoint } from './assemble-point';
import { calculatePortfolioValueByDate } from './portfolio-value';
import type { NetWorthHistoryResultMinor } from './types';

export type { NetWorthHistoryResultMinor } from './types';

// Collateral excluded from stats isn't in the point's assets, so its loans stay unsecured.
const getCollateralKindByLoan = async ({ userId }: { userId: number }): Promise<Map<string, LoanCollateralKind>> => {
  const loans = await LoanDetails.findAll({
    where: { userId, securedByAccountId: { [Op.ne]: null } },
    attributes: ['accountId'],
    include: [
      {
        model: Accounts,
        as: 'securedByAccount',
        attributes: ['accountCategory'],
        where: { excludeFromStats: false },
      },
    ],
  });

  return new Map(
    loans.flatMap(({ accountId, securedByAccount }) => {
      const kind = getLoanCollateralKind({ category: securedByAccount?.accountCategory });
      return kind ? [[accountId, kind] as const] : [];
    }),
  );
};

/**
 * Every account's balance at a snapshot date, netted against the account's credit
 * limit (absent when the setting is off, and never present for a loan). A missing
 * snapshot key on a present account is a key-derivation bug — the series fills
 * every snapshot day — so it fails loud rather than zeroing the account.
 */
const readAccountBalances = ({
  series,
  categoryByAccount,
  collateralKindByLoan,
  snapshotDate,
  userId,
  creditLimitMinorByAccount,
}: {
  series: Record<string, Record<string, number>>;
  categoryByAccount: Map<string, string>;
  collateralKindByLoan: Map<string, LoanCollateralKind>;
  snapshotDate: string;
  userId: number;
  creditLimitMinorByAccount: Map<string, number>;
}): AccountBalanceAtSnapshot[] => {
  const dateKey = toBalanceDateKey(snapshotDate);

  return Object.entries(series).map(([accountId, rawMinorByDate]) => {
    const rawMinor = rawMinorByDate[dateKey];
    if (rawMinor === undefined) {
      logger.error('Net-worth history: per-account series missing a snapshot day', {
        userId,
        accountId,
        snapshotDate,
        accountsDateKey: dateKey,
      });
      throw new UnexpectedError({
        message: 'Net-worth history: an account series is missing a snapshot day.',
      });
    }
    return {
      category: categoryByAccount.get(accountId),
      minor: asMinorUnits(rawMinor - (creditLimitMinorByAccount.get(accountId) ?? 0)),
      securedBy: collateralKindByLoan.get(accountId),
    };
  });
};

/**
 * Value for one non-account asset class (vehicles, portfolios, ventures) at a
 * snapshot date. `map` is null when the user has nothing in that asset class —
 * a real zero. When `map` is present but missing `dateStr`, that's a
 * key-derivation bug — the calculator fills every requested date — so it fails
 * loud instead of letting `?? 0` silently drop the asset class.
 */
const readAssetValue = <T extends number>({
  map,
  dateStr,
  label,
  userId,
}: {
  map: Map<string, T> | null;
  dateStr: string;
  label: string;
  userId: number;
}): number => {
  if (map === null) return 0;

  const value = map.get(dateStr);
  if (value !== undefined) return value;

  logger.error('Net-worth history: asset value map missing a snapshot day', { userId, label, dateStr });
  throw new UnexpectedError({
    message: `Net-worth history: ${label} value map is missing a snapshot day.`,
  });
};

/**
 * Assemble the `degraded` payload from the portfolio valuation's two independent
 * data-quality failures, or `undefined` when neither fired. The wire contract
 * forbids an empty object: a truthiness check on `degraded` alone decides whether
 * the client renders a warning, so each inner field is set only when non-empty and
 * the whole object is dropped when both are.
 */
const buildDegraded = ({
  unpricedSecurities,
  fxFallbackCurrencies,
}: {
  unpricedSecurities: NetWorthHistoryUnpricedSecurity[];
  fxFallbackCurrencies: string[];
}): NetWorthHistoryDegraded | undefined => {
  const degraded: NetWorthHistoryDegraded = {};
  if (unpricedSecurities.length > 0) degraded.unpricedSecurities = unpricedSecurities;
  if (fxFallbackCurrencies.length > 0) degraded.fxFallbackCurrencies = fxFallbackCurrencies;

  return degraded.unpricedSecurities || degraded.fxFallbackCurrencies ? degraded : undefined;
};

/**
 * Assets/liabilities/net-worth series: one end-of-bucket balance snapshot per
 * granularity bucket over [from, to], the last bucket clamped to `to`. Assets =
 * every non-liability account plus portfolios (holdings + uninvested cash),
 * ventures and vehicles. Every account that can cross zero — cards, overdrafts
 * and plain deposit accounts — is classified per account by balance sign at each
 * snapshot: an owing (negative) balance sums into a liability kind, while a
 * positive balance counts as assets. An overdrawn deposit account has no liability
 * category of its own, so its owed balance joins the overdraft kind. Loans are
 * always liabilities at their whole signed value. All amounts are base-currency
 * minor units at `decimals`; the serializer converts to decimals.
 *
 * `includeCreditLimit` means a stored balance on an account with a limit embeds
 * that limit. Subtract it per account before the sign split, or undrawn credit
 * counts as cash.
 */
export const getNetWorthHistory = async ({
  userId,
  from,
  to,
  granularity,
  splitRealAssets = false,
  includeCreditLimit = false,
  decimals,
  baseCurrencyCode,
  timezone,
}: {
  userId: number;
  from: string;
  to: string;
  timezone?: string;
  granularity: NetWorthHistoryGranularity;
  /** Off: `asset` accounts fold into `assets.cash` and `assets.realAssets` stays 0. */
  splitRealAssets?: boolean;
  includeCreditLimit?: boolean;
  /** Decimals of the base currency: the minor-unit scale every series is summed at. */
  decimals: number;
  /** User's base currency code, or null when unset. */
  baseCurrencyCode: string | null;
}): Promise<NetWorthHistoryResultMinor> => {
  // Weekly buckets follow ISO weeks (Monday start) — the shared spec every stats
  // report uses, so week edges line up across the analytics pages.
  const buckets = generatePeriodBuckets({ from, to, granularity });

  if (buckets.length === 0) {
    return { points: [] };
  }

  // Past this cap the chart is unreadable anyway and a fine-grained all-time range
  // would price holdings on thousands of days — the client should pick a coarser
  // granularity instead.
  if (buckets.length > MAX_NET_WORTH_HISTORY_BUCKETS) {
    throw new ValidationError({
      message: t({ key: 'stats.netWorthHistoryTooManyPoints' }),
      details: { maxPoints: MAX_NET_WORTH_HISTORY_BUCKETS, requestedPoints: buckets.length },
    });
  }

  // Holdings are valued on these days only (the boundary-dates optimization) —
  // never per calendar day, which is what keeps an all-time range affordable.
  const snapshotDates = buckets.map((bucket) => format(bucket.periodEnd, 'yyyy-MM-dd'));

  const minDate = snapshotDates[0]!;
  const maxDate = snapshotDates[snapshotDates.length - 1]!;

  // The account partitions span the full requested range, not just the snapshot
  // span: a Balances row dated between `from` and the first bucket end must anchor
  // the first snapshot instead of letting a later row back-fill over it.
  const accountsRange = { from, to: maxDate };
  const externallyValuedCategories = ACCOUNT_CATEGORIES_BY_NET_WORTH_MODE.external;

  // One read transaction pins a single Postgres connection across the fan-out
  // below, rather than each branch checking out its own and a burst of report
  // loads draining the pool.
  const [
    { accountSeries, categoryByAccount, creditLimitMinorByAccount },
    vehicleValuesByDate,
    portfolioValuation,
    ventureValuesByDate,
    collateralKindByLoan,
  ] = await withTransaction(async () => {
    const userBaseCurrencyPromise: Promise<Pick<UsersCurrencies, 'currencyCode'> | null> = Promise.resolve(
      baseCurrencyCode !== null ? { currencyCode: baseCurrencyCode } : null,
    );

    return Promise.all([
      // One per-account series for every account valued from Balances, classified
      // per account after the fetch. Fill and back-fill are decided per account.
      // Externally valued categories (vehicles) enter assets through their own
      // series below.
      (async () => {
        const accounts = await Accounts.findAll({
          where: { userId, excludeFromStats: false, accountCategory: { [Op.notIn]: externallyValuedCategories } },
          attributes: ['id', 'accountCategory', 'type', 'creditLimit', 'refCreditLimit', 'refInitialBalance'],
        });
        // Back-fill the days before each loan's first row from its opening balance
        // (`refInitialBalance`, immutable on payment) so a payoff dated on the
        // anchor day can't retroactively rewrite the loan balance on earlier days.
        const openingMinorByAccount = new Map(
          accounts
            .filter((a) => getAccountCategoryMeta({ category: a.accountCategory }).netWorth.mode === 'liability')
            .map((a) => [a.id, a.refInitialBalance.toMinorUnits({ decimals })]),
        );

        const rows = await getBalanceHistoryRows({
          userId,
          ...accountsRange,
          decimals,
          timezone,
          resolvedAccountIds: accounts.map((a) => a.id),
        });

        // Only loan-category accounts own a `LoanDetails` row.
        const loanIds = new Set<string>(
          accounts.filter((a) => a.accountCategory === ACCOUNT_CATEGORIES.loan).map((a) => a.id),
        );
        const debtStartByAccount = await getLoanDebtStartByAccount({
          rows: rows.filter((row) => loanIds.has(row.accountId)),
        });

        return {
          accountSeries: fillPerAccountBalanceSeries({
            data: rows,
            ...accountsRange,
            targetDates: snapshotDates,
            openingMinorByAccount,
            debtStartByAccount,
          }),
          categoryByAccount: new Map(accounts.map((a) => [a.id as string, a.accountCategory])),
          creditLimitMinorByAccount: includeCreditLimit
            ? nettedCreditLimitMinorByAccount({ accounts, decimals })
            : new Map<string, number>(),
        };
      })(),
      calculateVehiclesBalanceHistory({
        userId,
        maxDate,
        uniqueDates: snapshotDates,
        userBaseCurrencyPromise,
        decimals,
      }),
      calculatePortfolioValueByDate({ userId, snapshotDates, userBaseCurrencyPromise, decimals }),
      calculateVentureBalanceHistory({
        userId,
        minDate,
        maxDate,
        uniqueDates: snapshotDates,
        userBaseCurrencyPromise,
        decimals,
      }),
      getCollateralKindByLoan({ userId }),
    ]);
  })();

  // A user with no data still gets one all-zero point per bucket — the chart
  // renders a flat zero line for the requested range rather than an empty state.
  // An account missing from the category map (created between the two reads)
  // classifies as a general account rather than being dropped.
  const points = snapshotDates.map((dateStr) =>
    assembleNetWorthPoint({
      date: dateStr,
      accountBalances: readAccountBalances({
        series: accountSeries,
        categoryByAccount,
        collateralKindByLoan,
        snapshotDate: dateStr,
        userId,
        creditLimitMinorByAccount,
      }),
      portfolioMinor: asMinorUnits(
        readAssetValue({ map: portfolioValuation.valuesByDate, dateStr, label: 'portfolio', userId }),
      ),
      vehicleMinor: asMinorUnits(readAssetValue({ map: vehicleValuesByDate, dateStr, label: 'vehicle', userId })),
      ventureMinor: asMinorUnits(readAssetValue({ map: ventureValuesByDate, dateStr, label: 'venture', userId })),
      splitRealAssets,
    }),
  );

  return {
    points,
    degraded: buildDegraded({
      unpricedSecurities: portfolioValuation.unpricedSecurities,
      fxFallbackCurrencies: portfolioValuation.fxFallbackCurrencies,
    }),
  };
};
