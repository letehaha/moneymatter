import { describe, expect, it } from 'vitest';
import { ref } from 'vue';
import type { ComposerTranslation } from 'vue-i18n';

import { getLoanPaymentRules } from './loan-payment-rules';

const t = ((key: string) => key) as unknown as ComposerTranslation;

const build = (overrides: Partial<Parameters<typeof getLoanPaymentRules>[0]> = {}) =>
  getLoanPaymentRules({
    t,
    amount: 100,
    minAmount: 0.01,
    maxPayment: 500,
    formattedMaxPayment: '$500',
    decimals: 2,
    isPreAnchor: false,
    isInterestWithinRemainder: true,
    ...overrides,
  });

const passes = ({ rule, value }: { rule: unknown; value: unknown }) =>
  (rule as { $validator: (value: unknown) => boolean }).$validator(value);

describe('getLoanPaymentRules', () => {
  it('accepts a zero principal but rejects a negative one', () => {
    expect(passes({ rule: build().principal.minValue, value: 0 })).toBe(true);
    expect(passes({ rule: build().principal.required, value: 0 })).toBe(true);
    expect(passes({ rule: build().principal.minValue, value: -0.01 })).toBe(false);
  });

  it('rejects a cross-currency loan-side amount below the smallest currency unit', () => {
    expect(passes({ rule: build().targetAmount.minValue, value: 0 })).toBe(false);
    expect(passes({ rule: build().targetAmount.minValue, value: 0.01 })).toBe(true);
  });

  it('rejects a principal above the payment amount', () => {
    expect(passes({ rule: build().principal.notAboveAmount, value: 100.01 })).toBe(false);
    expect(passes({ rule: build().principal.notAboveAmount, value: 100 })).toBe(true);
  });

  it('reports a principal above the amount before an overpay', () => {
    const keys = Object.keys(build().principal);
    expect(keys.indexOf('notAboveAmount')).toBeLessThan(keys.indexOf('notOverpay'));
  });

  it('rejects an overpay unless the payment predates the balance anchor', () => {
    expect(passes({ rule: build().targetAmount.notOverpay, value: 600 })).toBe(false);
    expect(passes({ rule: build({ isPreAnchor: true }).targetAmount.notOverpay, value: 600 })).toBe(true);
  });

  it('rejects interest that does not fit in the remainder', () => {
    expect(passes({ rule: build({ isInterestWithinRemainder: false }).interest.notAboveRemainder, value: 10 })).toBe(
      false,
    );
    expect(passes({ rule: build().interest.notAboveRemainder, value: 10 })).toBe(true);
  });

  it('leaves empty values to the required rule', () => {
    const rules = build({ amount: '' });
    for (const value of [null, '']) {
      expect(passes({ rule: rules.principal.notOverpay, value })).toBe(true);
      expect(passes({ rule: rules.principal.notAboveAmount, value })).toBe(true);
    }
    expect(passes({ rule: rules.principal.notAboveAmount, value: 50 })).toBe(true);
  });

  it('reads getter inputs when validating, not when building', () => {
    const amount = ref(100);
    const isPreAnchor = ref(false);
    const rules = build({ amount: () => amount.value, isPreAnchor });

    expect(passes({ rule: rules.principal.notAboveAmount, value: 150 })).toBe(false);
    expect(passes({ rule: rules.principal.notOverpay, value: 600 })).toBe(false);

    amount.value = 200;
    isPreAnchor.value = true;

    expect(passes({ rule: rules.principal.notAboveAmount, value: 150 })).toBe(true);
    expect(passes({ rule: rules.principal.notOverpay, value: 600 })).toBe(true);
  });
});
