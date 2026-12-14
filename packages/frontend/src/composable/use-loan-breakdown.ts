import { outstandingAmount } from '@/common/utils/loan-outstanding-amount';
import { estimateLoanInterest, estimateLoanPrincipal } from '@/common/utils/loan-principal-estimate';
import { roundToDecimals } from '@/js/helpers/currency-decimals';
import type { LoanDetailsApiResponse } from '@bt/shared/types';
import { type MaybeRefOrGetter, type Ref, computed, ref, toValue, watch } from 'vue';

export interface LoanBreakdown {
  principal: number;
  interest: number;
  other: number;
}

// A cleared input holds '' at runtime.
export const toNumberOrNull = ({ value }: { value: unknown }) => (value == null || value === '' ? null : Number(value));

export const useLoanBreakdown = ({
  loanDetails,
  currentBalance,
  decimals,
  amount,
  principal,
  interest,
  countPrincipalAsSpending,
  isEdit,
  isCrossCurrency,
  startPrincipalTouched = false,
}: {
  loanDetails: MaybeRefOrGetter<
    | Pick<LoanDetailsApiResponse, 'plannedPayment' | 'fixedPrincipal' | 'interestRate' | 'countPrincipalAsSpending'>
    | null
    | undefined
  >;
  /** Loan account balance, negative for a liability. */
  currentBalance: MaybeRefOrGetter<number>;
  /** Decimals of the loan currency. */
  decimals: MaybeRefOrGetter<number>;
  amount: MaybeRefOrGetter<number | string | null>;
  principal: Ref<number | null>;
  /** Null when the payment isn't split into interest. */
  interest: Ref<number | null>;
  /** Null until the user picks: the payment then follows the loan's own setting. */
  countPrincipalAsSpending: Ref<boolean | null>;
  isEdit: MaybeRefOrGetter<boolean>;
  isCrossCurrency: MaybeRefOrGetter<boolean>;
  startPrincipalTouched?: boolean;
}) => {
  // Untouched, the principal follows the amount: the estimate on create, the amount itself on edit.
  const isPrincipalTouched = ref(startPrincipalTouched);
  const autoPrincipal = computed(() => {
    const value = Number(toValue(amount));
    if (toValue(amount) == null || !(value > 0)) return null;
    const details = toValue(loanDetails);
    if (toValue(isEdit) || !details) return value;
    return (
      estimateLoanPrincipal({
        outstanding: outstandingAmount({ balance: toValue(currentBalance) }),
        amount: value,
        plannedPayment: details.plannedPayment,
        fixedPrincipal: details.fixedPrincipal,
        interestRate: details.interestRate,
        decimals: toValue(decimals),
      }) ?? value
    );
  });
  watch(
    autoPrincipal,
    (value) => {
      if (!isPrincipalTouched.value) principal.value = value;
    },
    { immediate: true },
  );
  watch(
    () => toValue(isCrossCurrency),
    () => {
      isPrincipalTouched.value = false;
      principal.value = autoPrincipal.value;
    },
  );

  // A new payment's interest follows the estimate until the user edits it; an edit keeps the stored value.
  const isInterestTouched = ref(toValue(isEdit));
  const autoInterest = computed(() => {
    const amountValue = toNumberOrNull({ value: toValue(amount) });
    const principalValue = toNumberOrNull({ value: principal.value });
    const details = toValue(loanDetails);
    if (toValue(isEdit) || !details || amountValue == null || principalValue == null) return null;
    return estimateLoanInterest({
      outstanding: outstandingAmount({ balance: toValue(currentBalance) }),
      amount: amountValue,
      principal: principalValue,
      fixedPrincipal: details.fixedPrincipal,
      interestRate: details.interestRate,
      decimals: toValue(decimals),
    });
  });
  watch(
    autoInterest,
    (value) => {
      if (!isInterestTouched.value) interest.value = value;
    },
    { immediate: true },
  );
  const isInterestEstimate = computed(() => !isInterestTouched.value && interest.value != null);

  const principalModel = computed({
    get: () => principal.value,
    set: (value: number | null) => {
      isPrincipalTouched.value = true;
      principal.value = value;
    },
  });
  const interestModel = computed({
    get: () => interest.value,
    set: (value: number | null) => {
      isInterestTouched.value = true;
      interest.value = value;
    },
  });

  const effectiveCountPrincipalAsSpending = computed({
    get: () => countPrincipalAsSpending.value ?? toValue(loanDetails)?.countPrincipalAsSpending ?? true,
    set: (value: boolean) => {
      countPrincipalAsSpending.value = value;
    },
  });

  const breakdown = computed<LoanBreakdown | null>(() => {
    const amountValue = toNumberOrNull({ value: toValue(amount) });
    if (toValue(isCrossCurrency) || amountValue == null || !(amountValue > 0)) return null;
    const principalValue = toNumberOrNull({ value: principal.value }) ?? 0;
    const interestValue = toNumberOrNull({ value: interest.value }) ?? 0;
    return {
      principal: principalValue,
      interest: interestValue,
      other: roundToDecimals({ value: amountValue - principalValue - interestValue, decimals: toValue(decimals) }),
    };
  });

  const isInterestWithinRemainder = computed(() => !breakdown.value?.interest || breakdown.value.other >= 0);

  return {
    principalModel,
    interestModel,
    countPrincipalAsSpending: effectiveCountPrincipalAsSpending,
    isInterestEstimate,
    breakdown,
    isInterestWithinRemainder,
  };
};
