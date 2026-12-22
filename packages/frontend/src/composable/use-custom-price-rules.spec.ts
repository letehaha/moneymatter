import { CUSTOM_SECURITY_LIMITS } from '@bt/shared/types/investments';
import { addDays } from 'date-fns';

import { useCustomPriceRules } from './use-custom-price-rules';

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const accepts = ({ rule, value }: { rule: unknown; value: unknown }) =>
  (rule as { $validator: (value: unknown) => boolean }).$validator(value);

describe('useCustomPriceRules', () => {
  const { price, date } = useCustomPriceRules().value;

  it.each([
    [0, true],
    [CUSTOM_SECURITY_LIMITS.maxPrice, true],
    [CUSTOM_SECURITY_LIMITS.maxPrice + 1, false],
    [-1, false],
    [Number.NaN, false],
    [null, false],
  ])('price %s is accepted: %s', (value, expected) => {
    expect(accepts({ rule: price.inRange, value })).toBe(expected);
  });

  it('accepts an empty price, but not an invalid one, when it is optional', () => {
    const { inRange } = useCustomPriceRules({ isOptional: true }).value.price;
    expect(accepts({ rule: inRange, value: null })).toBe(true);
    expect(accepts({ rule: inRange, value: -1 })).toBe(false);
  });

  it.each([
    [new Date(), true],
    [new Date(1970, 0, 1), true],
    [new Date(1969, 11, 31), false],
    [addDays(new Date(), 1), false],
  ])('date %s is accepted: %s', (value, expected) => {
    expect(accepts({ rule: date.inRange, value })).toBe(expected);
  });
});
