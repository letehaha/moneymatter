import {
  API_ERROR_CODES,
  ASSET_CLASS,
  CUSTOM_SECURITY_LIMITS,
  type CustomSecurityPortfolio,
  INVESTMENT_TRANSACTION_CATEGORY,
  PLANS,
  SECURITY_PROVIDER,
  SECURITY_TYPE,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { toUtcDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import { connection } from '@models/index';
import Securities from '@models/investments/securities.model';
import { PNG_1X1_DATA_URL } from '@tests/fixtures/logo-images';
import * as helpers from '@tests/helpers';
import type { ErrorResponse } from '@tests/helpers/common';
import { addDays, subDays } from 'date-fns';

const tooFar = toUtcDateString(addDays(new Date(), 3));
const tooSmall = CUSTOM_SECURITY_LIMITS.minPositivePrice / 10;

const storedDays = async ({ securityId }: { securityId: string }) =>
  (await helpers.getSecuritiesPricesByDate({ params: { securityId }, raw: true }))
    .map((price) => ({
      date: toUtcDateString(price.date),
      price: Number(price.priceClose),
      source: price.source,
    }))
    .toSorted((a, b) => a.date.localeCompare(b.date));

const onlyHolding = async ({ portfolioId }: { portfolioId: string }) => {
  const holdings = await helpers.getHoldings({ portfolioId, payload: {}, raw: true });
  expect(holdings).toHaveLength(1);
  return holdings[0]!;
};

describe('Custom securities', () => {
  it('validates, creates, reads, updates and deletes them, with one logo each and up to the limit', async () => {
    expect(await helpers.listCustomSecurities({ raw: true })).toEqual([]);

    const invalid = [
      { symbol: ' ' },
      { symbol: 'X'.repeat(CUSTOM_SECURITY_LIMITS.symbolMaxLength + 1) },
      { name: '' },
      { currencyCode: 'ZZZ' },
      { securityType: 'options' as never },
      { price: { date: '2024-02-30', price: 1 } },
      { price: { date: '1969-12-31', price: 1 } },
      { price: { date: tooFar, price: 1 } },
      { price: { date: '2024-01-01', price: -1 } },
      { price: { date: '2024-01-01', price: tooSmall } },
      { price: { date: '2024-01-01', price: CUSTOM_SECURITY_LIMITS.maxPrice + 1 } },
    ];
    for (const overrides of invalid) {
      const response = await helpers.createCustomSecurity({ payload: helpers.buildCustomSecurityPayload(overrides) });
      expect({ overrides, statusCode: response.statusCode }).toEqual({ overrides, statusCode: 422 });
    }
    expect(await helpers.listCustomSecurities({ raw: true })).toEqual([]);

    const createdResponse = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: ' fund ', exchangeName: 'OTC' }),
    });
    expect(createdResponse.statusCode).toBe(201);
    const created = createdResponse.body.response;
    expect(created).toMatchObject({
      symbol: 'FUND',
      name: 'Private Fund',
      currencyCode: 'USD',
      securityType: SECURITY_TYPE.mutual_fund,
      exchangeName: 'OTC',
      latestPriceDate: '2024-01-10',
      portfolios: [],
    });
    expect(Number(created.latestPrice)).toBe(100);
    expect(await helpers.getCustomSecurity({ id: created.id, raw: true })).toEqual(created);
    expect(await helpers.listCustomSecurities({ raw: true })).toEqual([created]);

    const taken = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'Fund', name: 'Another' }),
    });
    expect(taken.statusCode).toBe(409);

    const withCurrency = await helpers.updateCustomSecurity({
      id: created.id,
      payload: { name: 'Converted', currencyCode: 'EUR' } as never,
    });
    expect(withCurrency.statusCode).toBe(422);
    const updated = await helpers.updateCustomSecurity({
      id: created.id,
      payload: { symbol: 'fnd2', name: 'Renamed', securityType: SECURITY_TYPE.stock, exchangeName: null },
      raw: true,
    });
    expect(updated).toEqual({
      ...created,
      symbol: 'FND2',
      name: 'Renamed',
      securityType: SECURITY_TYPE.stock,
      exchangeName: null,
    });

    await helpers.createCustomSecurity({ raw: true });
    const renameToTaken = await helpers.updateCustomSecurity({ id: created.id, payload: { symbol: 'FUND' } });
    expect(renameToTaken.statusCode).toBe(409);

    expect((await helpers.deleteCustomSecurity({ id: created.id })).statusCode).toBe(200);
    expect((await helpers.getCustomSecurity({ id: created.id })).statusCode).toBe(404);
    expect((await helpers.deleteCustomSecurity({ id: created.id })).statusCode).toBe(404);

    // A logo has one source at a time, and its image is dropped with it.
    const conflicting = { logoInitials: 'AB', logoDomain: 'example.com' };
    const rejected = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'LOGO', ...conflicting }),
    });
    expect(rejected.statusCode).toBe(422);

    const { id, logoImageId } = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'LOGO', logoImage: PNG_1X1_DATA_URL }),
      raw: true,
    });
    expect(await helpers.isLogoImageStored({ id: logoImageId! })).toBe(true);

    expect((await helpers.updateCustomSecurity({ id, payload: conflicting })).statusCode).toBe(422);
    const keptLogo = await helpers.updateCustomSecurity({ id, payload: { name: 'Renamed' }, raw: true });
    expect(keptLogo.logoImageId).toBe(logoImageId);

    const monogram = { logoInitials: 'AB', logoColor: '#112233' };
    const logo = { ...monogram, logoDomain: null, logoIcon: null, logoImageId: null };
    expect(await helpers.updateCustomSecurity({ id, payload: monogram, raw: true })).toMatchObject(logo);
    expect(await helpers.isLogoImageStored({ id: logoImageId! })).toBe(false);

    const uploaded = await helpers.updateCustomSecurity({ id, payload: { logoImage: PNG_1X1_DATA_URL }, raw: true });
    expect(uploaded).toMatchObject({ logoInitials: null, logoImageId: expect.any(String) });
    const removed = await helpers.updateCustomSecurity({ id, payload: { logoImage: null }, raw: true });
    expect(removed.logoImageId).toBeNull();
    expect(await helpers.isLogoImageStored({ id: uploaded.logoImageId! })).toBe(false);
    await helpers.updateCustomSecurity({ id, payload: monogram, raw: true });

    const portfolio = await helpers.createPortfolio({ payload: { name: 'Private' }, raw: true });
    await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: id }, raw: true });
    await helpers.createInvestmentTransaction({
      payload: { portfolioId: portfolio.id, securityId: id, date: '2024-01-15', quantity: '1', price: '100' },
      raw: true,
    });
    expect((await onlyHolding({ portfolioId: portfolio.id })).security).toMatchObject(logo);
    const activity = await helpers.getPortfolioActivity({ portfolioId: portfolio.id, raw: true });
    expect(activity.data[0]).toMatchObject({ kind: 'trade', security: logo });

    const { id: unusedId, logoImageId: unusedImageId } = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'UNUSED', logoImage: PNG_1X1_DATA_URL }),
      raw: true,
    });
    expect((await helpers.deleteCustomSecurity({ id: unusedId })).statusCode).toBe(200);
    expect(await helpers.isLogoImageStored({ id: unusedImageId! })).toBe(false);

    const { ownerUserId } = (await Securities.findByPk(id))!;
    const owned = await Securities.count({ where: { ownerUserId } });
    await Securities.bulkCreate(
      Array.from({ length: CUSTOM_SECURITY_LIMITS.maxPerUser - 1 - owned }, (_, index) => ({
        ownerUserId,
        providerName: SECURITY_PROVIDER.custom,
        symbol: `BULK${index}`,
        providerSymbol: `BULK${index}`,
        name: 'Bulk',
        currencyCode: 'USD',
        securityType: SECURITY_TYPE.stock,
        assetClass: ASSET_CLASS.stocks,
      })),
    );
    const lastAllowed = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'LAST' }),
    });
    expect(lastAllowed.statusCode).toBe(201);
    const overLimit = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'OVER' }),
    });
    expect(overLimit.statusCode).toBe(422);
  });

  it('adds, replaces and deletes dated prices, down to none, and needs Plus only to create one', async () => {
    const { id } = await helpers.createCustomSecurity({ raw: true });

    for (const prices of [
      [],
      [{ date: tooFar, price: 1 }],
      [{ date: '2024-03-01', price: tooSmall }],
      [
        { date: '2024-03-01', price: 1 },
        { date: '2024-03-01', price: 2 },
      ],
      // One bad row stores none of the batch.
      [
        { date: '2024-03-01', price: 1 },
        { date: '2024-03-02', price: -1 },
      ],
    ]) {
      expect((await helpers.saveCustomSecurityPrices({ id, prices })).statusCode).toBe(422);
    }
    expect(await storedDays({ securityId: id })).toHaveLength(1);

    const saved = await helpers.saveCustomSecurityPrices({
      id,
      prices: [
        { date: '2024-01-10', price: 101.123456 },
        { date: '2023-12-31', price: 90 },
        { date: '2024-03-01', price: 0 },
      ],
      raw: true,
    });
    expect(saved.latestPriceDate).toBe('2024-03-01');
    expect(Number(saved.latestPrice)).toBe(0);
    expect(await storedDays({ securityId: id })).toEqual([
      { date: '2023-12-31', price: 90, source: 'manual' },
      { date: '2024-01-10', price: 101.123456, source: 'manual' },
      { date: '2024-03-01', price: 0, source: 'manual' },
    ]);

    expect((await helpers.deleteCustomSecurityPrice({ id, date: '2024-02-01' })).statusCode).toBe(404);
    const afterDelete = await helpers.deleteCustomSecurityPrice({ id, date: '2024-03-01', raw: true });
    expect(afterDelete.latestPriceDate).toBe('2024-01-10');
    expect((await storedDays({ securityId: id })).map(({ date }) => date)).toEqual(['2023-12-31', '2024-01-10']);
    await helpers.deleteCustomSecurityPrice({ id, date: '2024-01-10', raw: true });
    const unpriced = await helpers.deleteCustomSecurityPrice({ id, date: '2023-12-31', raw: true });
    expect(unpriced).toMatchObject({ latestPrice: null, latestPriceDate: null });
    expect(await storedDays({ securityId: id })).toEqual([]);

    // The largest batch fits the request body limit.
    await helpers.saveCustomSecurityPrices({
      id,
      prices: Array.from({ length: CUSTOM_SECURITY_LIMITS.maxPricesPerRequest }, (_, index) => ({
        date: toUtcDateString(subDays(new Date('2024-01-01'), index)),
        price: 1234567890.1234567,
      })),
      raw: true,
    });
    expect(await storedDays({ securityId: id })).toHaveLength(CUSTOM_SECURITY_LIMITS.maxPricesPerRequest);

    await helpers.setUserBilling({ plan: PLANS.essential });

    const gated = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'NEW' }),
    });
    expect(gated.statusCode).toBe(ERROR_CODES.PaymentRequired);
    expect((gated.body.response as unknown as ErrorResponse).code).toBe(API_ERROR_CODES.planRequired);
    expect(await helpers.listCustomSecurities({ raw: true })).toHaveLength(1);

    const renamed = await helpers.updateCustomSecurity({ id, payload: { name: 'Renamed' }, raw: true });
    expect(renamed.name).toBe('Renamed');
    const priced = await helpers.saveCustomSecurityPrices({
      id,
      prices: [{ date: '2024-02-01', price: 5 }],
      raw: true,
    });
    expect(priced.latestPriceDate).toBe('2024-02-01');
    expect((await helpers.deleteCustomSecurityPrice({ id, date: '2024-02-01' })).statusCode).toBe(200);

    const portfolio = await helpers.createPortfolio({ payload: { name: 'Private' }, raw: true });
    const holding = await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: id } });
    expect(holding.statusCode).toBe(201);

    const [held] = await helpers.listCustomSecurities({ raw: true });
    expect(held!.portfolios).toHaveLength(1);
  });

  it('values holdings at the latest price, or at cost without one, and blocks deletion while they are used', async () => {
    // A price older than the first trade carries into the portfolio's annualized return.
    const sparse = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'SPARSE', price: { date: '2023-01-02', price: 200 } }),
      raw: true,
    });
    const sparsePortfolio = await helpers.createPortfolio({ payload: { name: 'Sparse' }, raw: true });
    await helpers.createHolding({ payload: { portfolioId: sparsePortfolio.id, securityId: sparse.id }, raw: true });
    await helpers.createInvestmentTransaction({
      payload: {
        portfolioId: sparsePortfolio.id,
        securityId: sparse.id,
        date: toUtcDateString(subDays(new Date(), 400)),
        quantity: '1',
        price: '100',
      },
      raw: true,
    });
    await helpers.saveCustomSecurityPrices({
      id: sparse.id,
      prices: [{ date: toUtcDateString(subDays(new Date(), 5)), price: 400 }],
      raw: true,
    });

    const returns = await helpers.getPortfoliosAnnualizedReturns({ raw: true });
    const own = returns.find((row) => row.portfolioId === sparsePortfolio.id)!;
    expect(own.hasEnoughHistory).toBe(true);
    // 200 to 400 over 400 days. Valuing the trade day at cost (100) would give about 254.
    expect(Number(own.annualizedReturn)).toBeCloseTo(88.2, 0);

    const unpricedSecurity = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'EURFUND', currencyCode: 'EUR', price: undefined }),
      raw: true,
    });
    expect(unpricedSecurity).toMatchObject({ latestPrice: null, latestPriceDate: null });
    expect(await storedDays({ securityId: unpricedSecurity.id })).toEqual([]);

    const eurPortfolio = await helpers.createPortfolio({ payload: { name: 'Euro' }, raw: true });
    await helpers.createHolding({
      payload: { portfolioId: eurPortfolio.id, securityId: unpricedSecurity.id },
      raw: true,
    });
    await helpers.createInvestmentTransaction({
      payload: {
        portfolioId: eurPortfolio.id,
        securityId: unpricedSecurity.id,
        date: '2024-01-15',
        quantity: '10',
        price: '100',
      },
      raw: true,
    });

    const atCost = await onlyHolding({ portfolioId: eurPortfolio.id });
    const summaryAtCost = await helpers.getPortfolioSummary({ portfolioId: eurPortfolio.id, raw: true });
    expect(atCost.latestPrice).toBeUndefined();
    expect(Number(atCost.marketValue)).toBe(1000);
    expect(Number(atCost.refMarketValue)).toBeGreaterThan(0);
    expect(Number(atCost.unrealizedGainValue)).toBe(0);
    expect(Number(summaryAtCost.totalCurrentValue)).toBeGreaterThan(0);
    expect(summaryAtCost.totalCurrentValue).toBe(summaryAtCost.totalCostBasis);
    expect(Number(summaryAtCost.unrealizedGainPercent)).toBe(0);

    await helpers.saveCustomSecurityPrices({
      id: unpricedSecurity.id,
      prices: [{ date: '2024-02-01', price: 150 }],
      raw: true,
    });
    expect(Number((await onlyHolding({ portfolioId: eurPortfolio.id })).marketValue)).toBe(1500);
    const summaryPriced = await helpers.getPortfolioSummary({ portfolioId: eurPortfolio.id, raw: true });
    expect(Number(summaryPriced.unrealizedGainPercent)).toBeCloseTo(50, 1);

    const { id } = await helpers.createCustomSecurity({ raw: true });
    const portfolio = await helpers.createPortfolio({ payload: { name: 'Private' }, raw: true });
    await helpers.updatePortfolio({
      portfolioId: portfolio.id,
      payload: { logoInitials: 'PR', logoColor: '#112233' },
      raw: true,
    });
    const heldNow = () => onlyHolding({ portfolioId: portfolio.id });

    expect((await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: id } })).statusCode).toBe(
      201,
    );
    await helpers.createInvestmentTransaction({
      payload: { portfolioId: portfolio.id, securityId: id, date: '2024-01-15', quantity: '10', price: '90' },
      raw: true,
    });

    const held = await heldNow();
    expect(held.security).toMatchObject({ symbol: 'FUND', providerName: SECURITY_PROVIDER.custom });
    expect(Number(held.marketValue)).toBe(1000);

    await helpers.saveCustomSecurityPrices({ id, prices: [{ date: '2024-06-01', price: 125 }], raw: true });
    expect(Number((await heldNow()).marketValue)).toBe(1250);

    // Charts and net worth read the stored daily closes, which must follow a replaced and a deleted price.
    await helpers.saveCustomSecurityPrices({
      id,
      prices: [
        { date: '2024-01-10', price: 110 },
        { date: '2024-07-01', price: 0 },
      ],
      raw: true,
    });
    const worthless = await heldNow();
    expect(Number(worthless.latestPrice)).toBe(0);
    expect(Number(worthless.marketValue)).toBe(0);
    await helpers.deleteCustomSecurityPrice({ id, date: '2024-07-01', raw: true });
    const [closes] = await connection.sequelize.query(
      `SELECT "priceClose" FROM "SecurityDailyCloses" WHERE "securityId" = :id ORDER BY "day"`,
      { replacements: { id } },
    );
    expect((closes as { priceClose: string }[]).map((close) => Number(close.priceClose))).toEqual([110, 125]);
    expect(Number((await heldNow()).marketValue)).toBe(1250);

    for (const date of ['2024-01-10', '2024-06-01']) await helpers.deleteCustomSecurityPrice({ id, date, raw: true });
    const unpricedAgain = await heldNow();
    expect(unpricedAgain.latestPrice).toBeUndefined();
    expect(Number(unpricedAgain.marketValue)).toBe(900);

    // Any portfolio with a holding or a trade of it blocks the deletion.
    const expectDeletionBlocked = async (state: Pick<CustomSecurityPortfolio, 'isTrashed' | 'isHeld'>) => {
      expect((await helpers.getCustomSecurity({ id, raw: true })).portfolios).toEqual([
        {
          id: portfolio.id,
          name: 'Private',
          portfolioType: portfolio.portfolioType,
          ...state,
          logoDomain: null,
          logoInitials: 'PR',
          logoColor: '#112233',
          logoIcon: null,
          logoImageId: null,
        },
      ]);
      const refused = await helpers.deleteCustomSecurity({ id });
      expect(refused.statusCode).toBe(409);
      expect(JSON.stringify(refused.body)).toContain('Private');
    };

    await expectDeletionBlocked({ isTrashed: false, isHeld: true });
    expect(Number((await heldNow()).quantity)).toBe(10);

    await helpers.createInvestmentTransaction({
      payload: {
        portfolioId: portfolio.id,
        securityId: id,
        category: INVESTMENT_TRANSACTION_CATEGORY.sell,
        date: '2024-08-01',
        quantity: '10',
        price: '100',
      },
      raw: true,
    });
    await expectDeletionBlocked({ isTrashed: false, isHeld: false });

    const removed = await helpers.deleteHolding({ payload: { portfolioId: portfolio.id, securityId: id } });
    expect(removed.statusCode).toBe(200);
    expect(await helpers.getHoldings({ portfolioId: portfolio.id, payload: {}, raw: true })).toEqual([]);
    await expectDeletionBlocked({ isTrashed: false, isHeld: false });

    expect((await helpers.deletePortfolio({ portfolioId: portfolio.id })).statusCode).toBe(200);
    await expectDeletionBlocked({ isTrashed: true, isHeld: false });
  });

  it('recalculates holdings when the type changes, and stays apart from the watchlist and listed securities', async () => {
    const coin = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'COIN', securityType: SECURITY_TYPE.crypto }),
      raw: true,
    });
    const coins = await helpers.createPortfolio({ payload: { name: 'Coins' }, raw: true });
    await helpers.createHolding({ payload: { portfolioId: coins.id, securityId: coin.id }, raw: true });
    for (const [category, quantity] of [
      [INVESTMENT_TRANSACTION_CATEGORY.buy, '1'],
      [INVESTMENT_TRANSACTION_CATEGORY.sell, '3'],
    ] as const) {
      await helpers.createInvestmentTransaction({
        payload: { portfolioId: coins.id, securityId: coin.id, category, date: '2024-01-15', quantity, price: '100' },
        raw: true,
      });
    }

    expect(Number((await onlyHolding({ portfolioId: coins.id })).quantity)).toBe(-2);
    for (const { securityType, quantity, isHeld } of [
      { securityType: SECURITY_TYPE.stock, quantity: 0, isHeld: false },
      { securityType: SECURITY_TYPE.crypto, quantity: -2, isHeld: true },
    ] as const) {
      const changed = await helpers.updateCustomSecurity({ id: coin.id, payload: { securityType }, raw: true });
      expect(changed.portfolios).toMatchObject([{ id: coins.id, isHeld }]);
      expect(Number((await onlyHolding({ portfolioId: coins.id })).quantity)).toBe(quantity);
    }

    const { id } = await helpers.createCustomSecurity({
      payload: helpers.buildCustomSecurityPayload({ symbol: 'AAPL', securityType: SECURITY_TYPE.stock }),
      raw: true,
    });
    const portfolio = await helpers.createPortfolio({ payload: { name: 'Mixed' }, raw: true });
    await helpers.createHolding({ payload: { portfolioId: portfolio.id, securityId: id }, raw: true });

    const watched = await helpers.createWatchlistItem({
      portfolioId: portfolio.id,
      payload: { securityId: id },
    });
    expect(watched.statusCode).toBe(404);

    const searchResult = await helpers.searchSecurityViaFmp({
      symbol: 'AAPL',
      name: 'Apple Inc.',
      portfolioId: portfolio.id,
    });
    expect(searchResult.isInPortfolio).toBe(false);
    const [listed] = await helpers.seedSecurities([{ symbol: 'AAPL', name: 'Apple Inc.' }]);
    expect(listed!.id).not.toBe(id);
    expect(listed!.ownerUserId).toBeNull();
  });

  it('is invisible and unusable to other users, who can define the same ticker', async () => {
    const mine = await helpers.createCustomSecurity({ raw: true });
    const stored = (await Securities.findByPk(mine.id))!;

    const other = await helpers.provisionSecondUserWithBaseCurrency();
    await helpers.asUser({
      cookies: other.cookies,
      fn: async () => {
        expect(await helpers.listCustomSecurities({ raw: true })).toEqual([]);
        const statuses = {
          get: (await helpers.getCustomSecurity({ id: mine.id })).statusCode,
          update: (await helpers.updateCustomSecurity({ id: mine.id, payload: { name: 'Hijacked' } })).statusCode,
          delete: (await helpers.deleteCustomSecurity({ id: mine.id })).statusCode,
          savePrices: (
            await helpers.saveCustomSecurityPrices({ id: mine.id, prices: [{ date: '2024-05-05', price: 1 }] })
          ).statusCode,
          deletePrice: (await helpers.deleteCustomSecurityPrice({ id: mine.id, date: '2024-01-10' })).statusCode,
        };
        expect(statuses).toEqual({ get: 404, update: 404, delete: 404, savePrices: 404, deletePrice: 404 });

        expect((await helpers.getAllSecurities({ raw: true })).map((row) => row.id)).not.toContain(mine.id);
        expect(await helpers.getSecuritiesPricesByDate({ params: { securityId: mine.id }, raw: true })).toEqual([]);
        expect(
          await helpers.getSecuritiesPricesByDate({ params: { securityId: mine.id, daily: true }, raw: true }),
        ).toEqual([]);
        expect((await helpers.getSecuritiesPricesByDate({ raw: true })).map((price) => price.securityId)).not.toContain(
          mine.id,
        );

        const portfolio = await helpers.createPortfolio({ payload: { name: 'Other' }, raw: true });
        const holding = await helpers.createHolding({
          payload: { portfolioId: portfolio.id, securityId: mine.id },
        });
        expect(holding.statusCode).toBe(404);

        const imported = await helpers.investmentImportExecute({
          payload: {
            holdings: [
              helpers.buildImportHolding({
                portfolioId: portfolio.id,
                security: stored,
                transactions: [{ date: '2024-02-01', side: 'buy', quantity: '1', price: '1' }],
              }),
            ],
            skipTempIds: [],
          },
          raw: true,
        });
        expect(imported).toMatchObject({
          createdTransactions: 0,
          skippedHoldings: 1,
          warnings: [{ code: 'HOLDING_SETUP_FAILED', params: { symbol: 'FUND' } }],
        });
        expect(await helpers.getHoldings({ portfolioId: portfolio.id, payload: {}, raw: true })).toEqual([]);

        const own = await helpers.createCustomSecurity({
          payload: helpers.buildCustomSecurityPayload({ name: 'Theirs' }),
          raw: true,
        });
        expect(own).toMatchObject({ symbol: 'FUND', name: 'Theirs' });
      },
    });

    expect(await helpers.listCustomSecurities({ raw: true })).toEqual([mine]);
    expect((await helpers.getCustomSecurity({ id: generateRandomRecordId() })).statusCode).toBe(404);
  });
});
