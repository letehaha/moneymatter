import { until } from '@common/helpers';
import { toUtcDateString } from '@common/utils/date';
import { describe, expect, it, jest } from '@jest/globals';
import SecurityPricing from '@models/investments/security-pricing.model';
import { restClient } from '@polygon.io/client-js';
import { priceHistoryBackfillCron } from '@root/crons/price-history-backfill';
import * as helpers from '@tests/helpers';

const mockedPolygonAggregates = jest.mocked(jest.mocked(restClient).getMockImplementation()!('test').stocks.aggregates);

const TRADE_DAYS_AGO = 400;
const tradeDay = toUtcDateString(helpers.utcDaysAgo({ days: TRADE_DAYS_AGO }));

const firstCloseDay = async ({ securityId }: { securityId: string }) => {
  const row = await SecurityPricing.findOne({ where: { securityId }, order: [['date', 'ASC']] });
  return row ? toUtcDateString(row.date) : null;
};

const syncedSymbols = () => mockedPolygonAggregates.mock.calls.map(([symbol]) => symbol).toSorted();

/** One close every 7 days, the longest break that still counts as covered. */
const weeklyCloses = ({ from, to }: { from: number; to: number }) =>
  Array.from({ length: Math.floor((from - to) / 7) + 1 }, (_, week) => ({ days: from - week * 7, price: '90' }));

describe('Backfill of missing price history', () => {
  it('loads history after an import, after a restore and weekly, only for securities with days missing since their first trade', async () => {
    const portfolio = await helpers.createPortfolio({
      payload: helpers.buildPortfolioPayload({ name: 'Backfill' }),
      raw: true,
    });
    const [late, holed, covered] = await helpers.seedSecurities([
      { symbol: 'LATE', name: 'Late Fund' },
      { symbol: 'HOLE', name: 'Holed Fund' },
      { symbol: 'COVR', name: 'Covered Fund' },
    ]);
    // Traded before the 1-year crypto window and covered since its start, so nothing more can be loaded.
    const coin = await helpers.createTestSecurity({ symbol: 'COIN', crypto: true });

    mockedPolygonAggregates.mockResolvedValue({
      results: [
        { t: helpers.utcDaysAgo({ days: TRADE_DAYS_AGO }).getTime(), c: 90 },
        { t: helpers.utcDaysAgo({ days: TRADE_DAYS_AGO - 1 }).getTime(), c: 91 },
      ],
    });

    const resetPrices = async ({ latePrices }: { latePrices: { days: number; price: string }[] }) => {
      await helpers.setDailyPrices({ securityId: late!.id, prices: latePrices });
      await helpers.setDailyPrices({
        securityId: holed!.id,
        prices: [...weeklyCloses({ from: TRADE_DAYS_AGO, to: 200 }), ...weeklyCloses({ from: 100, to: 2 })],
      });
      await helpers.setDailyPrices({
        securityId: covered!.id,
        prices: weeklyCloses({ from: TRADE_DAYS_AGO - 3, to: 2 }),
      });
      await helpers.setDailyPrices({ securityId: coin.id, prices: weeklyCloses({ from: 362, to: 2 }) });
      mockedPolygonAggregates.mockClear();
    };
    const expectGapsBackfilled = async () => {
      await until(async () => syncedSymbols().length >= 2, { timeout: 3000, interval: 50 });
      await helpers.sleep(100);
      expect(syncedSymbols()).toEqual(['HOLE', 'LATE']);
      expect(await firstCloseDay({ securityId: late!.id })).toBe(tradeDay);
    };

    await resetPrices({ latePrices: [{ days: 2, price: '100' }] });
    const imported = await helpers.investmentImportExecute({
      payload: {
        holdings: [covered!, late!, holed!, coin].map((security) =>
          helpers.buildImportHolding({
            portfolioId: portfolio.id,
            security,
            transactions: [{ date: tradeDay, side: 'buy', quantity: '1', price: '90' }],
          }),
        ),
        skipTempIds: [],
      },
      raw: true,
    });
    expect(imported).toMatchObject({ createdSecurities: 0, createdTransactions: 4 });
    await expectGapsBackfilled();

    const backup = await helpers.exportBackup();
    await resetPrices({ latePrices: [] });
    await helpers.restoreBackupAndWait({ fileContent: backup.body.toString('base64') });
    await expectGapsBackfilled();

    // The cron has no HTTP surface. The first security it syncs fails, and the second one still runs.
    await resetPrices({ latePrices: [] });
    mockedPolygonAggregates.mockRejectedValueOnce(new Error('provider down'));
    expect(await priceHistoryBackfillCron.triggerManualSync()).toEqual({ tradedSecurities: 4, missing: 2, failed: 1 });
    expect(syncedSymbols()).toEqual(['HOLE', 'LATE']);
  });
});
