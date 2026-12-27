import { ACCOUNT_STATUSES, type BalanceForecastResponse, type RecordId, isCashCategory } from '@bt/shared/types';
import { getBaseCurrencyPrecision, getConversionDecimals } from '@common/lib/currency-precision';
import { Money, minorUnitsToApiDecimal } from '@common/types/money';
import { toZonedDateString } from '@common/utils/date';
import { t } from '@i18n/index';
import { ExchangeRateUnavailableError, NotFoundError, ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import { calculateRefAmountFromParams } from '@services/calculate-ref-amount.service';
import { getExchangeRate } from '@services/user-exchange-rate';
import { Op } from 'sequelize';

import { type ForecastItem, eachDay, forecastDailyBalances } from './forecast-engine';
import { type AccountForecastInputs, loadAccountlessItems, loadForecastInputs } from './forecast-inputs';

const isForecastableAccount = ({ account }: { account: Accounts }) =>
  account.status === ACCOUNT_STATUSES.active && isCashCategory({ category: account.accountCategory });

/** No ids: every active cash account of the user. Ids: exactly those accounts, all owned by the user, active and cash. */
const resolveAccounts = async ({ userId, accountIds }: { userId: number; accountIds?: RecordId[] }) => {
  if (!accountIds?.length) {
    const accounts = await Accounts.findAll({ where: { userId, status: ACCOUNT_STATUSES.active } });
    return accounts.filter((account) => isForecastableAccount({ account }));
  }

  const ids = [...new Set(accountIds)];
  const accounts = await Accounts.findAll({ where: { userId, id: { [Op.in]: ids } } });
  if (accounts.length !== ids.length) {
    throw new NotFoundError({ message: t({ key: 'accounts.accountNotFound' }) });
  }
  if (accounts.some((account) => !isForecastableAccount({ account }))) {
    throw new ValidationError({ message: t({ key: 'calendar.accountNotSupported' }) });
  }
  return accounts;
};

/** Converts an amount of the account's currency to the base currency at `date`'s rate; null without a rate. */
const toBaseConverter = async ({
  userId,
  account,
  baseCode,
  date,
}: {
  userId: number;
  account: Accounts;
  baseCode: string;
  date: Date;
}) => {
  try {
    const [{ rate }, decimals] = await Promise.all([
      getExchangeRate({ userId, date, baseCode: account.currencyCode, quoteCode: baseCode }),
      getConversionDecimals({
        userId,
        definitionOwnerUserId: account.userId,
        baseCode: account.currencyCode,
        quoteCode: baseCode,
      }),
    ]);
    return ({ amount }: { amount: Money }) => calculateRefAmountFromParams({ amount, rate, ...decimals });
  } catch (error) {
    if (!(error instanceof ExchangeRateUnavailableError)) throw error;
    logger.info('[Calendar] Account left out of the balance forecast: no exchange rate', {
      userId,
      accountId: account.id,
      currencyCode: account.currencyCode,
    });
    return null;
  }
};

/**
 * End-of-day balance for every local day of `[from, to]`: the account's own currency for one
 * account, otherwise the sum of each account's balance in the base currency at today's rate. Accounts
 * without a rate are left out of the sum and listed in `excludedAccountIds`; `days` is empty when none is left.
 * Without `accountIds`, loan payments and recurring payments tied to no account count too.
 */
export const getBalanceForecast = async ({
  userId,
  accountIds,
  from,
  to,
  timezone,
}: {
  userId: number;
  accountIds?: RecordId[];
  from: string;
  to: string;
  timezone: string;
}): Promise<BalanceForecastResponse> => {
  const accounts = await resolveAccounts({ userId, accountIds });
  const today = toZonedDateString({ date: new Date(), timezone });
  const inputs = await loadForecastInputs({ userId, accounts, from, to, today, timezone });
  const days = eachDay({ from, to });
  const balancesOf = ({
    input,
  }: {
    input: Pick<AccountForecastInputs, 'anchor' | 'posted'> & { pending: ForecastItem[] };
  }) => forecastDailyBalances({ anchor: input.anchor, today, days, posted: input.posted, pending: input.pending });
  const toForecastDays = ({ balances, decimals }: { balances: number[]; decimals: number }) =>
    days.map((date, index) => ({ date, balance: minorUnitsToApiDecimal({ value: balances[index]!, decimals }) }));

  const accountlessItems = async (currency: { quoteCode: string; decimals: number }) =>
    accountIds?.length ? [] : loadAccountlessItems({ userId, to, today, timezone, ...currency });

  const [single] = inputs;
  if (single && inputs.length === 1) {
    const accountless = await accountlessItems({
      quoteCode: single.account.currencyCode,
      decimals: single.decimals,
    });
    const input = { ...single, pending: [...single.pending, ...accountless] };
    return {
      currencyCode: single.account.currencyCode,
      days: toForecastDays({ balances: balancesOf({ input }), decimals: single.decimals }),
      excludedAccountIds: [],
    };
  }

  const base = await getBaseCurrencyPrecision({ userId });
  const converters = await Promise.all(
    inputs.map(({ account }) => toBaseConverter({ userId, account, baseCode: base.code, date: new Date(today) })),
  );

  const totals = days.map(() => 0);
  const excludedAccountIds: RecordId[] = [];
  for (const [index, input] of inputs.entries()) {
    const toBase = converters[index];
    if (!toBase) {
      excludedAccountIds.push(input.account.id);
      continue;
    }
    for (const [dayIndex, minor] of balancesOf({ input }).entries()) {
      const amount = toBase({ amount: Money.fromMinorUnits({ value: minor, decimals: input.decimals }) });
      totals[dayIndex] = totals[dayIndex]! + amount.toMinorUnits({ decimals: base.decimals });
    }
  }

  const hasTotal = excludedAccountIds.length < inputs.length;
  if (hasTotal) {
    const pending = await accountlessItems({ quoteCode: base.code, decimals: base.decimals });
    for (const [dayIndex, minor] of balancesOf({ input: { anchor: 0, posted: [], pending } }).entries()) {
      totals[dayIndex] = totals[dayIndex]! + minor;
    }
  }
  return {
    currencyCode: base.code,
    days: hasTotal ? toForecastDays({ balances: totals, decimals: base.decimals }) : [],
    excludedAccountIds,
  };
};
