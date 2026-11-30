import type { AccountGroups } from '@/common/types/models';
import { ACCOUNT_CATEGORIES, AccountModel } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { collectGroupAccounts, flattenAccounts, sumAccountsBaseBalance } from './account-totals';

// Readable string ids keep the flatten-order assertions legible; the account's
// branded RecordId is loosened here since these fixtures never round-trip through the API.
const makeAccount = (partial: {
  id?: string;
  currentBalance?: number;
  refCurrentBalance?: number;
  creditLimit?: number;
  refCreditLimit?: number;
  currencyCode?: string;
  accountCategory?: ACCOUNT_CATEGORIES;
}): AccountModel =>
  ({
    currentBalance: 0,
    refCurrentBalance: 0,
    creditLimit: 0,
    refCreditLimit: 0,
    currencyCode: 'USD',
    ...partial,
  }) as AccountModel;

const makeGroup = (partial: Partial<AccountGroups>): AccountGroups =>
  ({
    accounts: [],
    childGroups: [],
    ...partial,
  }) as AccountGroups;

describe('sumAccountsBaseBalance', () => {
  it('sums refCurrentBalance across accounts', () => {
    const result = sumAccountsBaseBalance({
      accounts: [
        makeAccount({ refCurrentBalance: 100, currencyCode: 'USD' }),
        makeAccount({ refCurrentBalance: 250.5, currencyCode: 'USD' }),
      ],
      baseCurrencyCode: 'USD',
      includeCreditLimit: false,
    });

    expect(result.total).toBe(350.5);
    expect(result.isApprox).toBe(false);
  });

  it('flags the total as approximate when any account is in a non-base currency', () => {
    const result = sumAccountsBaseBalance({
      accounts: [
        makeAccount({ refCurrentBalance: 100, currencyCode: 'USD' }),
        makeAccount({ refCurrentBalance: 40, currencyCode: 'EUR' }),
      ],
      baseCurrencyCode: 'USD',
      includeCreditLimit: false,
    });

    expect(result.total).toBe(140);
    expect(result.isApprox).toBe(true);
  });

  it('keeps the total exact when every account is already in the base currency', () => {
    const result = sumAccountsBaseBalance({
      accounts: [makeAccount({ refCurrentBalance: 10, currencyCode: 'PLN' })],
      baseCurrencyCode: 'PLN',
      includeCreditLimit: false,
    });

    expect(result.isApprox).toBe(false);
  });

  it('leaves the credit limit out of the total unless the setting is enabled', () => {
    const account = makeAccount({ currentBalance: 200, refCurrentBalance: 200, creditLimit: 500 });

    expect(
      sumAccountsBaseBalance({ accounts: [account], baseCurrencyCode: 'USD', includeCreditLimit: false }).total,
    ).toBe(200);
  });

  it('threads the credit-limit setting through to the base-currency total when enabled', () => {
    const account = makeAccount({
      currentBalance: 200,
      refCurrentBalance: 400,
      creditLimit: 500,
      refCreditLimit: 1000,
      currencyCode: 'EUR',
    });

    expect(
      sumAccountsBaseBalance({ accounts: [account], baseCurrencyCode: 'USD', includeCreditLimit: true }).total,
    ).toBe(-600);
  });

  it('keeps the credit limit of an asset out of the total even when the setting is enabled', () => {
    const asset = makeAccount({
      currentBalance: 10_000,
      refCurrentBalance: 10_000,
      creditLimit: 200,
      refCreditLimit: 200,
      accountCategory: ACCOUNT_CATEGORIES.asset,
    });

    expect(sumAccountsBaseBalance({ accounts: [asset], baseCurrencyCode: 'USD', includeCreditLimit: true }).total).toBe(
      10_000,
    );
  });

  it('never flags approximate when the base currency is unknown', () => {
    const result = sumAccountsBaseBalance({
      accounts: [makeAccount({ refCurrentBalance: 5, currencyCode: 'EUR' })],
      baseCurrencyCode: undefined,
      includeCreditLimit: false,
    });

    expect(result.isApprox).toBe(false);
  });
});

describe('collectGroupAccounts', () => {
  it("returns a group's own accounts", () => {
    const group = makeGroup({ accounts: [makeAccount({ id: 'a' }), makeAccount({ id: 'b' })] });

    expect(collectGroupAccounts({ group }).map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('flattens accounts nested in descendant groups', () => {
    const group = makeGroup({
      accounts: [makeAccount({ id: 'root' })],
      childGroups: [
        makeGroup({
          accounts: [makeAccount({ id: 'child' })],
          childGroups: [makeGroup({ accounts: [makeAccount({ id: 'grandchild' })] })],
        }),
      ],
    });

    expect(collectGroupAccounts({ group }).map((a) => a.id)).toEqual(['root', 'child', 'grandchild']);
  });
});

describe('flattenAccounts', () => {
  it('returns an empty map for no groups', () => {
    expect(flattenAccounts({ groups: [] })).toEqual({});
  });

  it("keys a flat group's accounts by id", () => {
    const groups = [makeGroup({ accounts: [makeAccount({ id: 'a' }), makeAccount({ id: 'b' })] })];

    expect(Object.keys(flattenAccounts({ groups }))).toEqual(['a', 'b']);
  });

  it('includes accounts nested in descendant groups', () => {
    const groups = [
      makeGroup({
        accounts: [makeAccount({ id: 'root' })],
        childGroups: [
          makeGroup({
            accounts: [makeAccount({ id: 'child' })],
            childGroups: [makeGroup({ accounts: [makeAccount({ id: 'grandchild' })] })],
          }),
        ],
      }),
    ];

    expect(Object.keys(flattenAccounts({ groups })).sort()).toEqual(['child', 'grandchild', 'root']);
  });

  it('collapses an account that appears in two groups into one entry', () => {
    const groups = [
      makeGroup({ accounts: [makeAccount({ id: 'shared', refCurrentBalance: 10 })] }),
      makeGroup({ accounts: [makeAccount({ id: 'shared', refCurrentBalance: 20 })] }),
    ];

    const result = flattenAccounts({ groups });

    expect(Object.keys(result)).toEqual(['shared']);
    expect(result.shared!.refCurrentBalance).toBe(20);
  });
});
