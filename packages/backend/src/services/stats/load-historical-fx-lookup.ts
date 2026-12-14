import ExchangeRates from '@models/exchange-rates.model';
import UserExchangeRates from '@models/user-exchange-rates.model';
import { API_LAYER_BASE_CURRENCY_CODE } from '@services/exchange-rates/constants';
import { endOfDay, parseISO, startOfDay } from 'date-fns';
import { Op } from 'sequelize';

import { buildUsdRateLookup } from './build-usd-rate-lookup';
import {
  buildUserRatesMap,
  createFindLatestUsdRate,
  createGetExchangeRate,
} from './get-combined-balance-history/exchange-rate-lookup';

type OnMissingRate = Parameters<typeof createGetExchangeRate>[0]['onMissingRate'];

/**
 * Per-day `currency → base` converter for the balance-history reports, over
 * `[fromDate, toDate]` (`yyyy-MM-dd`, inclusive). User overrides win, then the
 * USD-pivot cross-rate carried forward from the latest stored day; see
 * `createGetExchangeRate` for the fallbacks `onMissingRate` reports.
 *
 * `currencyCodes` must list every currency the caller converts: one missing
 * here has no rate loaded and converts 1:1. When all of them are the base
 * currency nothing is queried.
 */
export const loadHistoricalFxLookup = async ({
  userId,
  baseCurrencyCode,
  currencyCodes,
  fromDate,
  toDate,
  onMissingRate,
}: {
  userId: number;
  baseCurrencyCode: string;
  currencyCodes: string[];
  fromDate: string;
  toDate: string;
  onMissingRate: OnMissingRate;
}): Promise<(currencyCode: string, dateStr: string) => number> => {
  const foreignCurrencyCodes = [...new Set(currencyCodes)].filter((code) => code !== baseCurrencyCode);

  if (foreignCurrencyCodes.length === 0) {
    return createGetExchangeRate({
      userBaseCurrencyCode: baseCurrencyCode,
      userRatesMap: new Map(),
      findLatestUsdRate: createFindLatestUsdRate({ usdRatesMap: new Map(), usdRateDatesByQuote: new Map() }),
      onMissingRate,
    });
  }

  // System rates are stored only as `USD → X`, so the cross-rate needs the base
  // currency's row too. USD itself resolves to 1 without a row.
  const usdRateQuoteCodes = [baseCurrencyCode, ...foreignCurrencyCodes].filter(
    (code) => code !== API_LAYER_BASE_CURRENCY_CODE,
  );

  const [userRates, systemRates] = await Promise.all([
    UserExchangeRates.findAll({
      where: {
        userId,
        baseCode: { [Op.in]: foreignCurrencyCodes },
        quoteCode: baseCurrencyCode,
        date: { [Op.between]: [fromDate, toDate] },
      },
      attributes: ['baseCode', 'quoteCode', 'date', 'rate'],
      raw: true,
    }),
    ExchangeRates.findAll({
      where: {
        baseCode: API_LAYER_BASE_CURRENCY_CODE,
        quoteCode: { [Op.in]: usdRateQuoteCodes },
        date: { [Op.between]: [startOfDay(parseISO(fromDate)), endOfDay(parseISO(toDate))] },
      },
      // Only indexed columns, so the range runs as an Index-Only Scan.
      attributes: ['quoteCode', 'date', 'rate'],
      order: [
        ['quoteCode', 'ASC'],
        ['date', 'ASC'],
      ],
      raw: true,
    }),
  ]);

  const { usdRatesMap, usdRateDatesByQuote } = await buildUsdRateLookup({
    systemRates,
    quoteCodes: usdRateQuoteCodes,
    windowStart: fromDate,
  });

  return createGetExchangeRate({
    userBaseCurrencyCode: baseCurrencyCode,
    userRatesMap: buildUserRatesMap(userRates),
    findLatestUsdRate: createFindLatestUsdRate({ usdRatesMap, usdRateDatesByQuote }),
    onMissingRate,
  });
};
