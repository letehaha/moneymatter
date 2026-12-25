import type { RecordId } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { describe, expect, it } from '@jest/globals';

import { type LoanCandidate, type PaymentCandidate, pickLoan } from './pick-loan';

const loan = (overrides: Partial<Omit<LoanCandidate, 'accountId'>> & { accountId?: string } = {}): LoanCandidate => ({
  currencyCode: 'USD',
  expectedPayment: Money.fromDecimal(1200),
  paymentDayOfMonth: 15,
  lenderName: 'chase',
  payeeIds: new Set(),
  ...overrides,
  accountId: (overrides.accountId ?? 'mortgage') as RecordId,
});

const payment = ({ amount = 900, ...rest }: Partial<Omit<PaymentCandidate, 'amount'>> & { amount?: number } = {}) => ({
  currencyCode: 'USD',
  dayOfMonth: 1,
  payeeId: null,
  text: 'grocery store',
  ...rest,
  amount: Money.fromDecimal(amount),
});

const pick = ({ of, loans = [loan()] }: { of: PaymentCandidate; loans?: LoanCandidate[] }) =>
  pickLoan({ payment: of, loans })?.accountId ?? null;

describe('pickLoan', () => {
  it('fits by the lender name as whole words only', () => {
    expect(pick({ of: payment({ text: 'chase mortgage 4521' }) })).toBe('mortgage');
    expect(pick({ of: payment({ text: 'purchase at store' }) })).toBeNull();
    expect(pick({ of: payment({ text: 'ab transfer' }), loans: [loan({ lenderName: 'ab' })] })).toBeNull();
    expect(pick({ of: payment(), loans: [loan({ lenderName: '' })] })).toBeNull();
  });

  it('fits by the payee of an earlier payment', () => {
    const loans = [loan({ lenderName: '', payeeIds: new Set(['bank']) })];
    expect(pick({ of: payment({ payeeId: 'bank' }), loans })).toBe('mortgage');
    expect(pick({ of: payment({ payeeId: 'shop' }), loans })).toBeNull();
  });

  it('refuses a named payment under half or over twice the expected amount, bounds included', () => {
    const named = (amount: number) => pick({ of: payment({ text: 'chase', amount }) });
    expect(named(599.99)).toBeNull();
    expect(named(600)).toBe('mortgage');
    expect(named(2400)).toBe('mortgage');
    expect(named(2400.01)).toBeNull();
  });

  it('skips the amount check for another currency or a loan without an expected payment', () => {
    expect(pick({ of: payment({ text: 'chase', amount: 5, currencyCode: 'EUR' }) })).toBe('mortgage');
    expect(pick({ of: payment({ text: 'chase', amount: 5 }), loans: [loan({ expectedPayment: null })] })).toBe(
      'mortgage',
    );
  });

  it('fits an unnamed payment by the exact amount near the due day, across a month end too', () => {
    const due = ({ dayOfMonth, dueDay }: { dayOfMonth: number; dueDay: number | null }) =>
      pick({ of: payment({ amount: 1200, dayOfMonth }), loans: [loan({ paymentDayOfMonth: dueDay })] });
    expect(due({ dayOfMonth: 20, dueDay: 15 })).toBe('mortgage');
    expect(due({ dayOfMonth: 21, dueDay: 15 })).toBeNull();
    expect(due({ dayOfMonth: 2, dueDay: 29 })).toBe('mortgage');
    expect(due({ dayOfMonth: 15, dueDay: null })).toBeNull();
    expect(pick({ of: payment({ amount: 1200.01, dayOfMonth: 15 }) })).toBeNull();
  });

  it('settles several fitting loans by the exact amount and gives up when that does not decide', () => {
    const loans = [loan(), loan({ accountId: 'car', expectedPayment: Money.fromDecimal(900) })];
    expect(pick({ of: payment({ text: 'chase', amount: 900 }), loans })).toBe('car');
    expect(pick({ of: payment({ text: 'chase', amount: 1000 }), loans })).toBeNull();
    expect(pick({ of: payment({ text: 'chase' }), loans: [] })).toBeNull();
  });
});
