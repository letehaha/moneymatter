import { recordId } from '@common/lib/zod/custom-types';
import { createHoldingBodySchema, SecuritySearchResultSchema } from '@controllers/investments/holdings/schemas';
import { createHoldingFromInput } from '@services/investments/holdings/create-holding-from-input.service';

import { defineTool } from '../define-tool';
import { presentHolding } from './holding-output';

export const createHoldingTool = defineTool({
  name: 'create_holding',
  toolset: 'investments',
  access: 'write',
  description:
    'Add a security to a portfolio, so investment transactions can be recorded against it. Pass exactly one of securityId (a security the app already knows) and searchResult (one result of search_securities, unchanged: the security is created from it first). Returns the holding with its securityId: use that securityId in create_investment_transaction. A security already in the portfolio is refused. Historical prices of a listed security load in the background; a custom investment has only the prices given to it with set_custom_security_prices.',
  input: {
    portfolioId: recordId().describe('Portfolio ID (from get_portfolios)'),
    securityId: recordId()
      .optional()
      .describe(
        'ID of a security the app already knows (from get_portfolio_holdings, or list_custom_securities for a custom investment). Set this or searchResult',
      ),
    searchResult: SecuritySearchResultSchema.optional().describe(
      'One result of search_securities, passed as it came back. Set this or securityId',
    ),
  },
  run: async ({ userId, args }) => {
    // The REST body rule: a portfolio plus exactly one of a security id and a search result.
    const { portfolioId, securityId, searchResult } = createHoldingBodySchema.parse(args);

    const holding = await createHoldingFromInput({ userId, portfolioId, securityId, searchResult });

    return presentHolding({ holding });
  },
});
