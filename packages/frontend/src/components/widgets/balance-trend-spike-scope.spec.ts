import { ACCOUNT_CATEGORIES, ACCOUNT_TYPES, type RecordId, type ResourceShareInfo } from '@bt/shared/types';

import { hasFxRevaluedAccount, isExchangeRateDriven, selectSpikeAccounts } from './balance-trend-spike-scope';
import type { BalanceTypeValue } from './net-worth-composition';

const account = ({
  id,
  accountCategory,
  currencyCode = 'SEK',
  type = ACCOUNT_TYPES.system,
  excludeFromStats = false,
  isOwner = true,
}: {
  id: string;
  accountCategory: ACCOUNT_CATEGORIES;
  currencyCode?: string;
  type?: ACCOUNT_TYPES;
  excludeFromStats?: boolean;
  isOwner?: boolean;
}) => ({
  id: id as RecordId,
  accountCategory,
  currencyCode,
  type,
  excludeFromStats,
  ...(!isOwner && { share: { isOwner } as ResourceShareInfo }),
});

const bank = account({ id: 'bank', accountCategory: ACCOUNT_CATEGORIES.general, type: ACCOUNT_TYPES.enableBanking });
const bankInr = account({ ...bank, id: 'bank-inr', currencyCode: 'INR' });
const savingInr = account({ id: 'saving-inr', accountCategory: ACCOUNT_CATEGORIES.saving, currencyCode: 'INR' });
const flatSek = account({ id: 'flat-sek', accountCategory: ACCOUNT_CATEGORIES.asset });
const flatInr = account({ id: 'flat-inr', accountCategory: ACCOUNT_CATEGORIES.asset, currencyCode: 'INR' });
const car = account({ id: 'car', accountCategory: ACCOUNT_CATEGORIES.vehicle });
const mortgage = account({ id: 'mortgage', accountCategory: ACCOUNT_CATEGORIES.loan });
const mortgageInr = account({ ...mortgage, id: 'mortgage-inr', currencyCode: 'INR' });

const accounts = [
  bank,
  savingInr,
  flatSek,
  flatInr,
  car,
  mortgage,
  account({ id: 'flat-hidden', accountCategory: ACCOUNT_CATEGORIES.asset, excludeFromStats: true }),
  account({ id: 'flat-shared', accountCategory: ACCOUNT_CATEGORIES.asset, isOwner: false }),
  account({ id: 'bank-shared', accountCategory: ACCOUNT_CATEGORIES.general, isOwner: false }),
];

const scopeIds = ({ balanceType }: { balanceType: BalanceTypeValue }) =>
  selectSpikeAccounts({ balanceType, accounts })?.map((a) => a.id) ?? null;

describe('components/widgets/balance-trend-spike-scope', () => {
  describe('selectSpikeAccounts', () => {
    test('total is unscoped', () => {
      expect(scopeIds({ balanceType: 'total' })).toBeNull();
    });

    test.each([
      ['accounts', ['bank', 'saving-inr']],
      ['realAssets', ['flat-sek', 'flat-inr']],
      ['vehicles', ['car']],
      ['loans', ['mortgage']],
      ['portfolios', []],
      ['ventures', []],
    ] as const)('%s -> %j', (balanceType, expected) => {
      expect(scopeIds({ balanceType })).toEqual(expected);
    });
  });

  describe('hasFxRevaluedAccount', () => {
    test.each([
      ['foreign-currency asset', [flatInr], true],
      ['base-currency asset', [flatSek], false],
      ['foreign bank-connected account', [bankInr], false],
      ['foreign loan', [mortgageInr], false],
      ['mixed scope with one re-valued account', [flatSek, bankInr, flatInr], true],
      ['mixed scope without a re-valued account', [flatSek, bankInr, mortgageInr], false],
      ['empty scope', [], false],
    ])('%s -> %s', (_label, scope, expected) => {
      expect(hasFxRevaluedAccount({ accounts: scope, baseCurrencyCode: 'SEK' })).toBe(expected);
    });

    test('unknown base currency -> false', () => {
      expect(hasFxRevaluedAccount({ accounts, baseCurrencyCode: undefined })).toBe(false);
    });
  });

  describe('isExchangeRateDriven', () => {
    test.each([
      ['re-valued scope, no transactions', [flatInr], [], true],
      ['re-valued scope, zero-amount transactions', [flatInr], [{ refAmount: 0 }], true],
      ['re-valued scope, a transaction moved money', [flatInr], [{ refAmount: 0 }, { refAmount: 625 }], false],
      ['re-valued scope, transactions not loaded', [flatInr], undefined, false],
      ['base-currency scope, no transactions', [flatSek], [], false],
      ['total line (empty scope), no transactions', [], [], false],
    ])('%s -> %s', (_label, scope, transactions, expected) => {
      expect(isExchangeRateDriven({ accounts: scope, baseCurrencyCode: 'SEK', transactions })).toBe(expected);
    });
  });
});
