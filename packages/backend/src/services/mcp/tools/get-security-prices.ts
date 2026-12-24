import { SECURITY_PROVIDER } from '@bt/shared/types/investments';
import { recordId } from '@common/lib/zod/custom-types';
import { securityPricesQuerySchema } from '@controllers/investments/prices/schemas';
import { NotFoundError } from '@js/errors';
import { getPrices } from '@services/investments/securities-price/get-prices.service';
import { findStoredSecurityBySymbol } from '@services/investments/securities/find-stored.service';
import { subDays } from 'date-fns';
import { z } from 'zod';

import { defineTool } from '../define-tool';
import { presentSecurityPrice } from './holding-output';

const shape = securityPricesQuerySchema.shape;

const DEFAULT_WINDOW_DAYS = 365;
const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 5000;

/** Exactly one of a security id and a symbol with its provider names the security; a symbol must match a stored one. */
async function resolveSecurityId({
  securityId,
  symbol,
  providerName,
}: {
  securityId?: string;
  symbol?: string;
  providerName?: SECURITY_PROVIDER;
}) {
  const bySymbol = symbol !== undefined || providerName !== undefined;

  if (securityId && bySymbol) throw new Error('Give securityId or symbol with providerName, not both.');
  if (securityId) return securityId;
  if (!symbol || !providerName) throw new Error('Give securityId, or both symbol and providerName.');

  const security = await findStoredSecurityBySymbol({ symbol, providerName });
  if (!security)
    throw new NotFoundError({ message: `Security ${symbol} (${providerName}) not found among stored securities.` });

  return security.id;
}

export const getSecurityPricesTool = defineTool({
  name: 'get_security_prices',
  toolset: 'investments',
  access: 'read',
  description:
    'Stored closing prices of one security, found by securityId or by symbol with providerName (a security that is stored, even without a holding; not found otherwise), oldest first, each with the date, the close, when it was recorded and its source, as { prices, total }. Without from the range starts 365 days before to (or before now), and at most limit rows come back (default 500, max 5000), the newest of the range, so total tells you when rows were left out: narrow from and to to see them. search_securities returns the symbol and providerName to look a stored security up by. Use get_portfolio_holdings for what a position is worth now.',
  input: {
    securityId: recordId()
      .optional()
      .describe(
        'Security ID (from get_portfolio_holdings, create_holding, list_custom_securities, or a search_securities result that carries one). Give this or symbol with providerName',
      ),
    symbol: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Symbol of a security already stored, as search_securities returns it (providerSymbol, or the ticker). Needs providerName; read-only, never adds a security',
      ),
    providerName: z
      .enum(SECURITY_PROVIDER)
      // The symbol lookup covers the shared catalog only.
      .exclude(['custom'])
      .optional()
      .describe('Provider of the stored security, as search_securities returns it. Needs symbol'),
    from: shape.from.describe(
      `Start of the range, ISO 8601 UTC (e.g. "2026-01-01T00:00:00Z"). Default: ${DEFAULT_WINDOW_DAYS} days before to (or before now)`,
    ),
    to: shape.to.describe('End of the range, ISO 8601 UTC. Default: no upper bound'),
    daily: z
      .boolean()
      .optional()
      .describe("true: one close per UTC day, the day's last stored price. Crypto stores several prices a day"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_LIMIT)
      .optional()
      .describe(`Most rows to return, the newest of the range (default ${DEFAULT_LIMIT}, max ${MAX_LIMIT})`),
  },
  run: async ({ userId, args }) => {
    // The REST query rule, `from` on or before `to`, which a plain input shape cannot carry.
    const { securityId: givenId, from, to, daily } = securityPricesQuerySchema.parse(args);
    const { symbol, providerName } = args;

    const securityId = await resolveSecurityId({ securityId: givenId, symbol, providerName });

    const toDate = to ? new Date(to) : undefined;
    // Prices are shared by all users and can be hourly, so an open range is cut to a year.
    const fromDate = from ? new Date(from) : subDays(toDate ?? new Date(), DEFAULT_WINDOW_DAYS);

    const prices = await getPrices({ userId, securityId, from: fromDate, to: toDate, daily });

    const ordered = prices.toSorted((a, b) => a.date.getTime() - b.date.getTime());

    return {
      prices: ordered.slice(-(args.limit ?? DEFAULT_LIMIT)).map((price) => presentSecurityPrice({ price })),
      total: ordered.length,
    };
  },
});
