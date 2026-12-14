import { describe, expect, it } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

import { useLoanBreakdown } from './use-loan-breakdown';

// 6% APR on 120,000 is 600 of interest a month, so a 1,000 planned payment leaves 400 of principal.
const LOAN_DETAILS = { plannedPayment: 1000, fixedPrincipal: null, interestRate: 6, countPrincipalAsSpending: true };

const setup = ({
  loanDetails = LOAN_DETAILS,
  amount = null,
  principal = null,
  interest = null,
  isEdit = false,
  isCrossCurrency = false,
  startPrincipalTouched = false,
}: {
  loanDetails?: {
    plannedPayment: number | null;
    fixedPrincipal: number | null;
    interestRate: number;
    countPrincipalAsSpending: boolean;
  };
  amount?: number | null;
  principal?: number | null;
  interest?: number | null;
  isEdit?: boolean;
  isCrossCurrency?: boolean;
  startPrincipalTouched?: boolean;
} = {}) => {
  const refs = {
    amount: ref<number | null>(amount),
    principal: ref<number | null>(principal),
    interest: ref<number | null>(interest),
    countPrincipalAsSpending: ref<boolean | null>(null),
    isCrossCurrency: ref(isCrossCurrency),
  };
  const result = effectScope().run(() =>
    useLoanBreakdown({
      loanDetails,
      currentBalance: -120_000,
      decimals: 2,
      amount: refs.amount,
      principal: refs.principal,
      interest: refs.interest,
      countPrincipalAsSpending: refs.countPrincipalAsSpending,
      isEdit,
      isCrossCurrency: refs.isCrossCurrency,
      startPrincipalTouched,
    }),
  )!;
  return { ...refs, ...result };
};

describe('useLoanBreakdown', () => {
  it('follows the amount with estimates until the principal is edited', async () => {
    const state = setup();

    state.amount.value = 1000;
    await nextTick();
    expect(state.principal.value).toBe(400);
    expect(state.interest.value).toBe(600);
    expect(state.isInterestEstimate.value).toBe(true);
    expect(state.breakdown.value).toEqual({ principal: 400, interest: 600, other: 0 });

    state.amount.value = 1100;
    await nextTick();
    expect(state.principal.value).toBe(500);

    state.principalModel.value = 450;
    await nextTick();
    expect(state.interest.value).toBe(600);
    expect(state.breakdown.value?.other).toBe(50);

    state.amount.value = 1200;
    await nextTick();
    expect(state.principal.value).toBe(450);
  });

  it('splits a new payment around the fixed principal', () => {
    const state = setup({ loanDetails: { ...LOAN_DETAILS, plannedPayment: null, fixedPrincipal: 300 }, amount: 1000 });
    expect(state.principal.value).toBe(300);
    expect(state.interest.value).toBe(700);
    expect(state.breakdown.value).toEqual({ principal: 300, interest: 700, other: 0 });
  });

  it('estimates from an amount that is already set', () => {
    const state = setup({ amount: 1000 });
    expect(state.principal.value).toBe(400);
    expect(state.interest.value).toBe(600);
  });

  it('clears the estimate once the interest is edited', async () => {
    const state = setup();
    state.amount.value = 1000;
    await nextTick();
    expect(state.isInterestEstimate.value).toBe(true);

    state.interestModel.value = 500;
    await nextTick();
    expect(state.isInterestEstimate.value).toBe(false);

    state.principalModel.value = 300;
    await nextTick();
    expect(state.interest.value).toBe(500);
  });

  it('flags interest above what the principal leaves', async () => {
    const state = setup();
    state.amount.value = 1000;
    await nextTick();
    state.interestModel.value = 700;
    await nextTick();
    expect(state.breakdown.value?.other).toBe(-100);
    expect(state.isInterestWithinRemainder.value).toBe(false);
  });

  it('keeps the stored values in edit mode', async () => {
    const state = setup({ amount: 1000, principal: 450, interest: 550, isEdit: true, startPrincipalTouched: true });
    await nextTick();
    expect(state.principal.value).toBe(450);
    expect(state.interest.value).toBe(550);
    expect(state.isInterestEstimate.value).toBe(false);

    state.amount.value = 1100;
    await nextTick();
    expect(state.principal.value).toBe(450);
    expect(state.interest.value).toBe(550);
  });

  it('makes an untouched edit principal follow the amount itself', async () => {
    const state = setup({ amount: 1000, principal: 1000, isEdit: true });
    state.amount.value = 1100;
    await nextTick();
    expect(state.principal.value).toBe(1100);
  });

  it('drops the split across currencies and resets the principal when it changes', async () => {
    const state = setup();
    state.amount.value = 1000;
    await nextTick();
    state.principalModel.value = 450;

    state.isCrossCurrency.value = true;
    await nextTick();
    expect(state.breakdown.value).toBeNull();
    expect(state.principal.value).toBe(400);

    state.isCrossCurrency.value = false;
    state.amount.value = 1100;
    await nextTick();
    expect(state.principal.value).toBe(500);
  });

  it('falls back to the loan setting for counting principal as spending', () => {
    const state = setup();
    expect(state.countPrincipalAsSpending.value).toBe(true);
    state.countPrincipalAsSpending.value = false;
    expect(state.countPrincipalAsSpending.value).toBe(false);
  });
});
