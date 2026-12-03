import { ACCOUNT_CATEGORIES, type MinorUnits, asMinorUnits, classifyNetWorthBalance } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';

import { type AccountBalanceAtSnapshot, assembleNetWorthPoint } from './assemble-point';

const balance = (minor: number, category?: string | null): AccountBalanceAtSnapshot => ({
  category,
  minor: asMinorUnits(minor),
});

const deposit = (minor: number) => balance(minor, ACCOUNT_CATEGORIES.general);
const creditCard = (minor: number) => balance(minor, ACCOUNT_CATEGORIES.creditCard);
const overdraft = (minor: number) => balance(minor, ACCOUNT_CATEGORIES.overdraft);
const loan = (minor: number) => balance(minor, ACCOUNT_CATEGORIES.loan);
const asset = (minor: number) => balance(minor, ACCOUNT_CATEGORIES.asset);

const assemble = (overrides: Partial<Parameters<typeof assembleNetWorthPoint>[0]> = {}) =>
  assembleNetWorthPoint({
    date: '2026-01-31',
    accountBalances: [],
    portfolioMinor: asMinorUnits(0),
    vehicleMinor: asMinorUnits(0),
    ventureMinor: asMinorUnits(0),
    splitRealAssets: true,
    ...overrides,
  });

describe('assembleNetWorthPoint', () => {
  it('sums secured loans per collateral kind without touching the totals', () => {
    const loans = [loan(-900), loan(-60), loan(-50), loan(-7)];
    const plain = assemble({ accountBalances: loans });
    const [house, houseTopUp, car, unsecured] = loans;
    const point = assemble({
      accountBalances: [
        { ...house!, securedBy: 'realAssets' },
        { ...houseTopUp!, securedBy: 'realAssets' },
        { ...car!, securedBy: 'vehicles' },
        unsecured!,
      ],
    });

    expect(plain.loanSecuredBy).toEqual({ realAssets: 0, vehicles: 0 });
    expect(point).toEqual({ ...plain, loanSecuredBy: { realAssets: -960, vehicles: -50 } });
  });

  it('counts a collateral only on the loan liability slot', () => {
    const point = assemble({
      accountBalances: [
        { ...deposit(-300), securedBy: 'realAssets' },
        { ...creditCard(-40), securedBy: 'vehicles' },
      ],
    });

    expect(point.loanSecuredBy).toEqual({ realAssets: 0, vehicles: 0 });
  });

  it('folds a positive deposit account into cash and leaves liabilities empty', () => {
    const point = assemble({ accountBalances: [deposit(1000)] });

    expect(point.assets.cash).toBe(1000);
    expect(point.assetsTotal).toBe(1000);
    expect(point.liabilitiesTotal).toBe(0);
    expect(point.netWorth).toBe(1000);
  });

  it('classifies an overdrawn deposit account as an overdraft liability, keeping cash non-negative', () => {
    const point = assemble({ accountBalances: [deposit(1000), deposit(-300)] });

    expect(point.assets.cash).toBe(1000);
    expect(point.liabilities[ACCOUNT_CATEGORIES.overdraft]).toBe(-300);
    expect(point.liabilitiesTotal).toBe(-300);
    expect(point.netWorth).toBe(700);
  });

  it('folds an overdrawn deposit account and an owing overdraft account into one overdraft total', () => {
    const point = assemble({ accountBalances: [deposit(-150), overdraft(-250)] });

    expect(point.assets.cash).toBe(0);
    expect(point.liabilities[ACCOUNT_CATEGORIES.overdraft]).toBe(-400);
    expect(point.liabilitiesTotal).toBe(-400);
    expect(point.netWorth).toBe(-400);
  });

  it('folds a positive-balance card or overdraft into cash, not into its liability kind', () => {
    const point = assemble({ accountBalances: [creditCard(400), overdraft(100)] });

    expect(point.assets.cash).toBe(500);
    expect(point.liabilities[ACCOUNT_CATEGORIES.creditCard]).toBe(0);
    expect(point.liabilities[ACCOUNT_CATEGORIES.overdraft]).toBe(0);
    expect(point.liabilitiesTotal).toBe(0);
  });

  it('splits an owing card and an own-funds card across the liability and cash', () => {
    const point = assemble({ accountBalances: [creditCard(-500), creditCard(700)] });

    expect(point.assets.cash).toBe(700);
    expect(point.liabilities[ACCOUNT_CATEGORIES.creditCard]).toBe(-500);
    expect(point.netWorth).toBe(200);
  });

  it('carries a loan at its whole signed value, and an overpaid loan reads positive', () => {
    const owing = assemble({ accountBalances: [loan(-1000)] });
    expect(owing.liabilities[ACCOUNT_CATEGORIES.loan]).toBe(-1000);
    expect(owing.liabilitiesTotal).toBe(-1000);

    const overpaid = assemble({ accountBalances: [loan(250)] });
    expect(overpaid.liabilities[ACCOUNT_CATEGORIES.loan]).toBe(250);
    expect(overpaid.assets.cash).toBe(0);
    expect(overpaid.liabilitiesTotal).toBe(250);
    expect(overpaid.netWorth).toBe(250);
  });

  it('counts a zero balance on a card as an asset, not a liability', () => {
    expect(classifyNetWorthBalance({ category: ACCOUNT_CATEGORIES.creditCard, amount: 0 })).toEqual({
      side: 'assets',
      kind: 'cash',
    });
  });

  it('keeps a negative asset balance inside realAssets instead of moving it to a liability', () => {
    const point = assemble({ accountBalances: [asset(500), asset(-300), deposit(100)] });

    expect(point.assets.realAssets).toBe(200);
    expect(point.assets.cash).toBe(100);
    expect(point.liabilities).toEqual({
      [ACCOUNT_CATEGORIES.creditCard]: 0,
      [ACCOUNT_CATEGORIES.loan]: 0,
      [ACCOUNT_CATEGORIES.overdraft]: 0,
    });
    expect(point.liabilitiesTotal).toBe(0);
    expect(point.netWorth).toBe(300);
  });

  it('folds asset balances into cash, signed, when real assets are not split out', () => {
    const point = assemble({ accountBalances: [asset(500), asset(-300), deposit(100)], splitRealAssets: false });

    expect(point.assets).toEqual({ cash: 300, investments: 0, vehicles: 0, ventures: 0, realAssets: 0 });
    expect(point.liabilitiesTotal).toBe(0);
    expect(point.netWorth).toBe(300);
  });

  it('ignores a vehicle account balance: vehicles are valued by their own series', () => {
    const point = assemble({
      accountBalances: [balance(9000, ACCOUNT_CATEGORIES.vehicle)],
      vehicleMinor: asMinorUnits(300),
    });

    expect(point.assets).toEqual({ cash: 0, investments: 0, vehicles: 300, ventures: 0, realAssets: 0 });
    expect(point.netWorth).toBe(300);
  });

  it.each([undefined, null, 'not-a-category'])(
    'treats an account with category %s as a general account',
    (category) => {
      const point = assemble({ accountBalances: [balance(400, category), balance(-100, category)] });

      expect(point.assets.cash).toBe(400);
      expect(point.liabilities[ACCOUNT_CATEGORIES.overdraft]).toBe(-100);
    },
  );

  it('sums every asset kind into assetsTotal and net worth', () => {
    const point = assemble({
      accountBalances: [deposit(100)],
      portfolioMinor: asMinorUnits(200),
      vehicleMinor: asMinorUnits(300),
      ventureMinor: asMinorUnits(400),
    });

    expect(point.assets).toEqual({ cash: 100, investments: 200, vehicles: 300, ventures: 400, realAssets: 0 });
    expect(point.assetsTotal).toBe(1000);
    expect(point.netWorth).toBe(1000);
  });

  it('nets assets against liabilities in net worth', () => {
    const point = assemble({
      accountBalances: [deposit(5000), creditCard(-800), loan(-1200)],
      portfolioMinor: asMinorUnits(3000),
    });

    expect(point.assetsTotal).toBe(8000);
    expect(point.liabilitiesTotal).toBe(-2000);
    expect(point.netWorth).toBe(6000);
  });
});

// Type-only guard: assembleNetWorthPoint returns MinorUnits-typed money everywhere.
const _minor: MinorUnits = assemble().netWorth;
void _minor;
