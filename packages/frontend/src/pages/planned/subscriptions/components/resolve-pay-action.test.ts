import { describe, expect, it } from 'vitest';

import { resolvePayAction } from './resolve-pay-action';

const base = {
  hasLinkedPayment: false,
  hasAccount: true,
  isOnBankAccount: false,
  hasPreview: true,
  hasFixedSameCurrencyAmount: true,
  alwaysConfirm: false,
};

describe('resolvePayAction', () => {
  it.each([
    ['manual account, fixed amount', {}, 'book'],
    ['manual account, fixed amount, always confirm', { alwaysConfirm: true }, 'transaction'],
    ['bank account, fixed amount', { isOnBankAccount: true }, 'mark'],
    ['no account', { hasAccount: false }, 'mark'],
    ['linked payment on a bank account', { hasLinkedPayment: true, isOnBankAccount: true }, 'existing'],
    ['linked payment on a manual account', { hasLinkedPayment: true }, 'existing'],
    ['failed preview', { hasPreview: false }, 'transaction'],
    ['variable or cross-currency amount', { hasFixedSameCurrencyAmount: false }, 'transaction'],
  ] as const)('%s -> %s', (_, overrides, expected) => {
    expect(resolvePayAction({ ...base, ...overrides })).toBe(expected);
  });
});
