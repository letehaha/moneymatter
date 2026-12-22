import { pickLogoFields } from '@/components/common/logo-selection';
import type { RecordId } from '@bt/shared/types';
import {
  type CustomSecurityModel,
  type CustomSecurityPortfolio,
  PORTFOLIO_TYPE,
  SECURITY_TYPE,
} from '@bt/shared/types/investments';

import { filterAndSortSecurities, formatPriceAge, needsPrice } from './custom-investments-list';

const NOW = new Date(2026, 11, 22, 12);

const portfolio = ({ isTrashed = false, isHeld = true } = {}): CustomSecurityPortfolio => ({
  ...pickLogoFields({}),
  id: 'p' as RecordId,
  name: 'Portfolio',
  portfolioType: PORTFOLIO_TYPE.investment,
  isTrashed,
  isHeld,
});

const security = (overrides: Partial<CustomSecurityModel>): CustomSecurityModel => ({
  ...pickLogoFields({}),
  id: 'id' as RecordId,
  symbol: 'SYM',
  name: 'Name',
  currencyCode: 'USD',
  securityType: SECURITY_TYPE.stock,
  exchangeName: null,
  latestPrice: '1',
  latestPriceDate: '2026-12-20',
  portfolios: [],
  ...overrides,
});

const FRESH = security({ name: 'Coins', symbol: 'GOLD', portfolios: [portfolio()] });
const OLD = security({ name: 'Shares', latestPriceDate: '2026-06-30', portfolios: [portfolio()] });
const NONE = security({
  name: 'Loan',
  securityType: SECURITY_TYPE.bond,
  latestPrice: null,
  latestPriceDate: null,
  portfolios: [portfolio()],
});
const UNUSED = security({ name: 'Alpha', latestPriceDate: '2026-01-08' });
const TRASHED = security({
  name: 'Trust',
  latestPriceDate: '2026-01-09',
  portfolios: [portfolio({ isTrashed: true })],
});

const list = (overrides: Partial<Parameters<typeof filterAndSortSecurities>[0]> = {}) =>
  filterAndSortSecurities({
    securities: [FRESH, OLD, NONE, UNUSED, TRASHED],
    query: '',
    type: 'all',
    usage: 'all',
    sort: 'name',
    now: NOW,
    ...overrides,
  }).map(({ name }) => name);

describe('filterAndSortSecurities', () => {
  it('sorts by name or by the day of the last price, a missing price counting as the oldest', () => {
    expect(list()).toEqual(['Alpha', 'Coins', 'Loan', 'Shares', 'Trust']);
    expect(list({ sort: 'oldestPrice' })).toEqual(['Loan', 'Alpha', 'Trust', 'Shares', 'Coins']);
    expect(list({ sort: 'newestPrice' })).toEqual(['Coins', 'Shares', 'Trust', 'Alpha', 'Loan']);
  });

  it('filters by usage, type and text, together', () => {
    expect(list({ usage: 'needsPrice' })).toEqual(['Loan', 'Shares']);
    expect(list({ usage: 'used' })).toEqual(['Coins', 'Loan', 'Shares', 'Trust']);
    expect(list({ usage: 'unused' })).toEqual(['Alpha']);
    expect(list({ type: SECURITY_TYPE.bond })).toEqual(['Loan']);
    expect(list({ query: 'SHAR' })).toEqual(['Shares']);
    expect(list({ query: ' gold ' })).toEqual(['Coins']);
    expect(list({ query: 'gold', usage: 'unused' })).toEqual([]);
  });
});

describe('needsPrice', () => {
  it('starts after 30 days', () => {
    const due = ({ latestPriceDate }: { latestPriceDate: string }) =>
      needsPrice({ security: { latestPriceDate, portfolios: [portfolio()] }, now: NOW });
    expect(due({ latestPriceDate: '2026-11-22' })).toBe(false);
    expect(due({ latestPriceDate: '2026-11-21' })).toBe(true);
  });

  it('skips an investment that is fully sold everywhere', () => {
    const due = ({ portfolios }: { portfolios: CustomSecurityPortfolio[] }) =>
      needsPrice({ security: { latestPriceDate: '2026-01-01', portfolios }, now: NOW });
    const sold = portfolio({ isHeld: false });
    expect(due({ portfolios: [sold] })).toBe(false);
    expect(due({ portfolios: [sold, portfolio({ isTrashed: true })] })).toBe(false);
    expect(due({ portfolios: [sold, portfolio()] })).toBe(true);
  });
});

describe('formatPriceAge', () => {
  it.each([
    ['2026-12-23', 'today'],
    ['2026-12-22', 'today'],
    ['2026-12-21', 'yesterday'],
    ['2026-12-09', '13 days ago'],
    ['2026-12-08', '2 weeks ago'],
    ['2026-09-14', '3 months ago'],
    ['2024-01-01', '2 years ago'],
  ])('%s is %s', (day, expected) => {
    expect(formatPriceAge({ day, now: NOW, locale: 'en' })).toBe(expected);
  });
});
