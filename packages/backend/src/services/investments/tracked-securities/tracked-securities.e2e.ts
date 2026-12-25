import { API_ERROR_CODES, PLANS, SECURITY_PROVIDER, TRACKED_SECURITIES_LIMIT } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import SecurityPricing from '@models/investments/security-pricing.model';
import TrackedSecurities from '@models/investments/tracked-securities.model';
import * as helpers from '@tests/helpers';
import type { ErrorResponse } from '@tests/helpers/common';
import { format } from 'date-fns';

const UNKNOWN_ID = '01900000-0000-7000-8000-000000000000';

const trackedSymbols = async () =>
  (await helpers.getTrackedSecurities({ raw: true })).map((tracked) => tracked.security.symbol);

describe('Tracked securities', () => {
  it('tracks by id and by search result, lists closes in the order added, keeps users apart, and untracks', async () => {
    expect(await helpers.getTrackedSecurities({ raw: true })).toEqual([]);

    const security = await helpers.createTestSecurity({ symbol: 'TRKA' });
    const unpriced = await helpers.createTestSecurity({ symbol: 'TRKB' });
    const created = await helpers.trackSecurity({ payload: { securityId: security.id } });
    expect(created.statusCode).toBe(201);
    await helpers.trackSecurity({ payload: { securityId: unpriced.id }, raw: true });
    // Tracking starts a background price backfill; drain it before pinning prices.
    await helpers.sleep(200);
    await SecurityPricing.destroy({ where: { securityId: unpriced.id } });
    await helpers.setDailyPrices({
      securityId: security.id,
      prices: [
        { days: 2, price: '100' },
        { days: 1, price: '110' },
        // Today's partial bar is not a close.
        { days: 0, price: '500' },
      ],
    });

    const [tracked, withoutPrice] = await helpers.getTrackedSecurities({ raw: true });
    expect(withoutPrice).toMatchObject({
      security: { id: unpriced.id },
      lastClose: null,
      lastCloseDate: null,
      changePercent: null,
    });
    await helpers.untrackSecurity({ securityId: unpriced.id });
    expect(tracked!.security).toMatchObject({
      id: security.id,
      symbol: 'TRKA',
      currencyCode: 'USD',
      providerName: SECURITY_PROVIDER.fmp,
      providerSymbol: 'TRKA',
    });
    expect(Number(tracked!.lastClose)).toBe(110);
    expect(tracked!.lastCloseDate).toBe(format(helpers.utcDaysAgo({ days: 1 }), 'yyyy-MM-dd'));
    expect(tracked!.changePercent).toBeCloseTo(10);

    // Tracking it again changes nothing.
    expect((await helpers.trackSecurity({ payload: { securityId: security.id } })).statusCode).toBe(201);
    expect(await trackedSymbols()).toEqual(['TRKA']);

    const searchResult = (await helpers.searchSecurities({ payload: { query: 'etest' }, raw: true })).find(
      (result) => result.symbol === 'ETEST',
    )!;
    const fromSearch = await helpers.trackSecurity({ payload: { searchResult }, raw: true });
    // The picker matches search results to tracked rows by the identity these fields build.
    expect(fromSearch.security).toMatchObject({
      symbol: 'ETEST',
      currencyCode: searchResult.currencyCode,
      assetClass: searchResult.assetClass,
      providerName: searchResult.providerName,
      providerSymbol: searchResult.providerSymbol,
    });
    expect(await trackedSymbols()).toEqual(['TRKA', 'ETEST']);

    const { cookies } = await helpers.signUpSecondUser();
    const [othersList, othersUntrack] = await helpers.asUser({
      cookies,
      fn: async () =>
        [
          await helpers.getTrackedSecurities({ raw: true }),
          await helpers.untrackSecurity({ securityId: security.id }),
        ] as const,
    });
    expect(othersList).toEqual([]);
    expect(othersUntrack.statusCode).toBe(200);
    expect(await trackedSymbols()).toEqual(['TRKA', 'ETEST']);

    expect((await helpers.untrackSecurity({ securityId: security.id })).statusCode).toBe(200);
    expect(await trackedSymbols()).toEqual(['ETEST']);
    // Untracking a security that is not tracked is a no-op.
    expect((await helpers.untrackSecurity({ securityId: security.id })).statusCode).toBe(200);
  });

  it('rejects unknown and custom securities, malformed bodies, the cap and plans without the feature', async () => {
    expect((await helpers.trackSecurity({ payload: { securityId: UNKNOWN_ID } })).statusCode).toBe(
      ERROR_CODES.NotFoundError,
    );
    expect((await helpers.trackSecurity({ payload: { securityId: 'not-an-id' } })).statusCode).toBe(
      ERROR_CODES.ValidationError,
    );
    expect((await helpers.trackSecurity({ payload: {} })).statusCode).toBe(ERROR_CODES.ValidationError);
    const custom = await helpers.createCustomSecurity({ raw: true });
    expect((await helpers.trackSecurity({ payload: { securityId: custom.id } })).statusCode).toBe(
      ERROR_CODES.NotFoundError,
    );

    const { id: userId } = await helpers.getUserInfo({ raw: true });
    const securities = await Promise.all(
      Array.from({ length: TRACKED_SECURITIES_LIMIT + 1 }, (_, index) =>
        helpers.createTestSecurity({ symbol: `CAP${index}` }),
      ),
    );
    const [last, overCap] = securities.slice(-2);
    await TrackedSecurities.bulkCreate(
      securities.slice(0, -2).map((security) => ({ userId, securityId: security.id })),
    );
    expect((await helpers.trackSecurity({ payload: { securityId: last!.id } })).statusCode).toBe(201);
    expect((await helpers.trackSecurity({ payload: { securityId: overCap!.id } })).statusCode).toBe(
      ERROR_CODES.ValidationError,
    );
    // At the cap, tracking an already tracked security still changes nothing.
    expect((await helpers.trackSecurity({ payload: { securityId: securities[0]!.id } })).statusCode).toBe(201);
    expect(await TrackedSecurities.count({ where: { userId } })).toBe(TRACKED_SECURITIES_LIMIT);

    // The cap is per user.
    const { cookies } = await helpers.signUpSecondUser();
    const othersTrack = await helpers.asUser({
      cookies,
      fn: () => helpers.trackSecurity({ payload: { securityId: overCap!.id } }),
    });
    expect(othersTrack.statusCode).toBe(201);
    await helpers.sleep(200);

    await helpers.setUserBilling({ plan: PLANS.essential });
    const gated = await Promise.all([
      helpers.getTrackedSecurities(),
      helpers.trackSecurity({ payload: { securityId: UNKNOWN_ID } }),
      helpers.untrackSecurity({ securityId: UNKNOWN_ID }),
    ]);
    expect(gated.map((response) => response.statusCode)).toEqual(gated.map(() => ERROR_CODES.PaymentRequired));
    expect((gated[0].body.response as unknown as ErrorResponse).code).toBe(API_ERROR_CODES.planRequired);
  });
});
