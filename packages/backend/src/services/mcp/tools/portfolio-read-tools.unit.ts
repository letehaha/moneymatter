import { describe, expect, it, jest } from '@jest/globals';
import { z } from 'zod';

jest.mock('@services/investments/portfolios/get-portfolio-summary.service', () => ({ getPortfolioSummary: jest.fn() }));
jest.mock('@services/investments/holdings/get-holdings.service', () => ({ getHoldings: jest.fn() }));

import { getPortfolioHoldingsTool } from './get-portfolio-holdings';
import { getPortfolioSummaryTool } from './get-portfolio-summary';

const PORTFOLIO_ID = '00000000-0000-4000-8000-000000000001';

describe('portfolio read tools', () => {
  it('reject a date, since they value current positions only', () => {
    for (const tool of [getPortfolioSummaryTool, getPortfolioHoldingsTool]) {
      const schema = z.strictObject(tool.input!);
      expect(schema.safeParse({ portfolioId: PORTFOLIO_ID }).success).toBe(true);
      expect(schema.safeParse({ portfolioId: PORTFOLIO_ID, date: '2026-02-01' }).success).toBe(false);
    }
  });
});
