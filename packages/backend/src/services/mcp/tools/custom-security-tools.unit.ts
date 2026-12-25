import { CUSTOM_SECURITY_LIMITS, FEATURES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { captureTools, makeExtra, parseToolResult } from '@tests/helpers/mcp-tools';

// Blocks the real services, whose import chains build queues at module scope and
// would open Redis connections in a unit test.
jest.mock('@services/investments/custom-securities/custom-securities.service', () => ({
  listCustomSecurities: jest.fn(),
  createCustomSecurity: jest.fn(),
}));
jest.mock('@services/investments/custom-securities/custom-security-prices.service', () => ({
  saveCustomSecurityPrices: jest.fn(),
}));
jest.mock('@services/currencies/base-currency-lock', () => ({ isBaseCurrencyChangeLocked: jest.fn() }));

import { isBaseCurrencyChangeLocked } from '@services/currencies/base-currency-lock';
import {
  createCustomSecurity,
  listCustomSecurities,
} from '@services/investments/custom-securities/custom-securities.service';
import { saveCustomSecurityPrices } from '@services/investments/custom-securities/custom-security-prices.service';

import { createCustomSecurityTool } from './create-custom-security';
import { listCustomSecuritiesTool } from './list-custom-securities';
import { setCustomSecurityPricesTool } from './set-custom-security-prices';

const SCOPES = ['finance:read', 'finance:write'];
const WRITE = makeExtra({ scopes: SCOPES });
const WRITE_PLUS = makeExtra({ scopes: SCOPES, features: [FEATURES.custom_investments] });

const id = '6a2f41a3-c54c-4b61-8a21-6f2f9e4f3a11';
const security = { id, symbol: 'FUND', name: 'Private fund', latestPrice: '10' };
const createInput = {
  symbol: 'fund',
  name: 'Private fund',
  securityType: 'mutual_fund',
  currencyCode: 'eur',
  logoIcon: 'food-24-regular',
};
const pricesInput = {
  id,
  prices: [
    { date: '2026-01-31', price: 104.2 },
    { date: '2026-02-28', price: 0 },
  ],
};

const lockCheck = jest.mocked(isBaseCurrencyChangeLocked);
const create = jest.mocked(createCustomSecurity);
const list = jest.mocked(listCustomSecurities);
const savePrices = jest.mocked(saveCustomSecurityPrices);

beforeEach(() => {
  jest.resetAllMocks();
  lockCheck.mockResolvedValue(false);
});

it('list_custom_securities returns the service result, for read-only users too', async () => {
  const tool = captureTools({ register: listCustomSecuritiesTool })[0]!;
  list.mockResolvedValueOnce([security] as never);

  const result = await tool.handler(makeExtra({ scopes: ['finance:read'], readOnly: true }));

  expect(list).toHaveBeenCalledWith({ userId: 42 });
  expect(parseToolResult({ result })).toEqual([security]);
});

describe('create_custom_security', () => {
  const tool = captureTools({ register: createCustomSecurityTool })[0]!;

  it('normalizes the ticker and currency, and returns the created investment', async () => {
    create.mockResolvedValueOnce(security as never);
    const price = { date: '2026-01-31', price: 10 };

    const result = await tool.handler({ ...createInput, price }, WRITE_PLUS);

    expect(create).toHaveBeenCalledWith({ userId: 42, ...createInput, symbol: 'FUND', currencyCode: 'EUR', price });
    expect(parseToolResult({ result })).toEqual(security);
  });

  it.each([
    { label: 'a missing name', input: { name: undefined } },
    { label: 'a non-ISO currency', input: { currencyCode: 'ZZZ' } },
    { label: 'a type custom investments do not have', input: { securityType: 'option' } },
    { label: 'a future first price', input: { price: { date: '2999-01-01', price: 1 } } },
    { label: 'an uploaded logo image', input: { logoImage: 'data:image/png;base64,AAAA' } },
  ])('rejects $label', ({ input }) => {
    expect(tool.config.inputSchema!.safeParse(createInput).success).toBe(true);
    expect(tool.config.inputSchema!.safeParse({ ...createInput, ...input }).success).toBe(false);
  });

  it('refuses two logos at once', async () => {
    await expect(tool.handler({ ...createInput, logoDomain: 'example.com' }, WRITE_PLUS)).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it('needs custom investments in the plan', async () => {
    await expect(tool.handler(createInput, WRITE)).rejects.toThrow(/not included in your current plan/);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('set_custom_security_prices', () => {
  const tool = captureTools({ register: setCustomSecurityPricesTool })[0]!;

  it('saves the prices without needing the plan feature', async () => {
    savePrices.mockResolvedValueOnce(security as never);

    const result = await tool.handler(pricesInput, WRITE);

    expect(savePrices).toHaveBeenCalledWith({ userId: 42, ...pricesInput });
    expect(parseToolResult({ result })).toEqual(security);
  });

  it.each([
    { label: 'no prices', prices: [] },
    { label: 'a repeated day', prices: [pricesInput.prices[0], pricesInput.prices[0]] },
    { label: 'a future day', prices: [{ date: '2999-01-01', price: 1 }] },
    { label: 'a day that does not exist', prices: [{ date: '2026-02-30', price: 1 }] },
    { label: 'a price in a currency of its own', prices: [{ date: '2026-01-31', price: 1, currency: 'USD' }] },
    { label: 'a negative price', prices: [{ date: '2026-01-31', price: -1 }] },
    {
      label: 'more prices than a call can carry',
      prices: Array.from({ length: CUSTOM_SECURITY_LIMITS.maxPricesPerRequest + 1 }, (_, day) => ({
        date: new Date(Date.UTC(2000, 0, 1 + day)).toISOString().slice(0, 10),
        price: 1,
      })),
    },
  ])('rejects $label', ({ prices }) => {
    expect(tool.config.inputSchema!.safeParse(pricesInput).success).toBe(true);
    expect(tool.config.inputSchema!.safeParse({ id, prices }).success).toBe(false);
  });

  it('accepts the day that has already started in the timezone furthest ahead, and none after it', () => {
    jest.useFakeTimers({ now: new Date('2026-01-01T12:00:00Z') });
    try {
      const accepts = (date: string) =>
        tool.config.inputSchema!.safeParse({ id, prices: [{ date, price: 1 }] }).success;
      expect([accepts('2026-01-02'), accepts('2026-01-03')]).toEqual([true, false]);
    } finally {
      jest.useRealTimers();
    }
  });
});

it.each([
  { tool: createCustomSecurityTool, input: createInput, service: create },
  { tool: setCustomSecurityPricesTool, input: pricesInput, service: savePrices },
])('$tool.name is refused without the write scope, to read-only users and while the lock is set', async (row) => {
  const { handler } = captureTools({ register: row.tool as typeof createCustomSecurityTool })[0]!;

  await expect(handler(row.input, makeExtra({ scopes: ['finance:read'] }))).rejects.toThrow(
    /Missing required scope: finance:write/,
  );
  await expect(handler(row.input, makeExtra({ scopes: SCOPES, readOnly: true }))).rejects.toThrow(
    /no longer includes editing/,
  );
  lockCheck.mockResolvedValue(true);
  await expect(handler(row.input, WRITE_PLUS)).rejects.toThrow(t({ key: 'currencies.baseCurrencyChangeInProgress' }));
  expect(row.service).not.toHaveBeenCalled();
});
