import { ACCOUNT_CATEGORIES, ACCOUNT_TYPES, NON_CASH_ACCOUNT_CATEGORIES, isDebtStyleAccount } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { describe, expect, it } from '@jest/globals';

import { isCreditLimitNetted } from './get-credit-limit-adjustment';

const account = ({
  creditLimit = '1000',
  accountCategory = ACCOUNT_CATEGORIES.creditCard,
  type = ACCOUNT_TYPES.system,
}: {
  creditLimit?: string;
  accountCategory?: ACCOUNT_CATEGORIES;
  type?: ACCOUNT_TYPES;
}) => ({ creditLimit: Money.fromDecimal(creditLimit), accountCategory, type });

describe('isCreditLimitNetted', () => {
  it('nets only a positive limit on a cash category of a non-debt-style account', () => {
    const debtStyleTypes = Object.values(ACCOUNT_TYPES).filter((accountType) => isDebtStyleAccount({ accountType }));
    expect(NON_CASH_ACCOUNT_CATEGORIES.length).toBeGreaterThan(0);
    expect(debtStyleTypes.length).toBeGreaterThan(0);

    const cases = [
      { label: 'positive limit, cash category', input: account({}), expected: true },
      { label: 'zero limit', input: account({ creditLimit: '0' }), expected: false },
      ...NON_CASH_ACCOUNT_CATEGORIES.map((accountCategory) => ({
        label: `non-cash category ${accountCategory}`,
        input: account({ accountCategory }),
        expected: false,
      })),
      ...debtStyleTypes.map((type) => ({
        label: `debt-style type ${type}`,
        input: account({ type }),
        expected: false,
      })),
    ];

    expect(cases.map(({ label, input }) => ({ label, netted: isCreditLimitNetted({ account: input }) }))).toEqual(
      cases.map(({ label, expected }) => ({ label, netted: expected })),
    );
  });
});
