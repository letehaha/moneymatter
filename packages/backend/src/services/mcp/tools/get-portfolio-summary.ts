import { recordId } from '@common/lib/zod/custom-types';
import { getPortfolioSummary } from '@services/investments/portfolios/get-portfolio-summary.service';

import { defineTool } from '../define-tool';

export const getPortfolioSummaryTool = defineTool({
  name: 'get_portfolio_summary',
  toolset: 'investments',
  access: 'read',
  description:
    "Portfolio-level aggregates for a single portfolio: total current market value, total cost basis, realized and unrealized gains (value and percent), cash balances, and total portfolio value (holdings + cash). Uses current positions and prices; for past dates use get_portfolio_value_history. All monetary values are decimals in the user's base currency.",
  input: {
    portfolioId: recordId().describe('Portfolio ID (from get_portfolios)'),
  },
  run: ({ userId, args }) =>
    getPortfolioSummary({
      userId,
      portfolioId: args.portfolioId,
    }),
});
