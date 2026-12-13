<script setup lang="ts">
import { getMaxLoanPayment, isLoanPaymentPreAnchor } from '@/common/utils/loan-payment';
import AccountSelectField from '@/components/fields/account-select-field.vue';
import { Callout } from '@/components/lib/ui/callout';
import InputField from '@/components/fields/input-field.vue';
import { useExchangeRates } from '@/composable/data-queries/currencies';
import { useLoans } from '@/composable/data-queries/loans';
import { useFormValidation } from '@/composable/form-validator';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { getCurrencyDecimals, getSmallestCurrencyUnit } from '@/js/helpers/currency-decimals';
import CurrencyChip from '@/components/common/currency-chip.vue';
import LoanBreakdownPanel from '@/components/common/loan-breakdown-panel.vue';
import { toNumberOrNull, useLoanBreakdown } from '@/composable/use-loan-breakdown';
import { NO_LOAN_RULES, getLoanPaymentRules } from '@/common/utils/loan-payment-rules';
import type { AccountModel, TransactionModel } from '@bt/shared/types';
import { computed, ref, toRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { isLoanCrossCurrency } from '../../helpers';
import type { FormLoanPayment } from '../../types';

const props = defineProps<{
  loan: AccountModel;
  loanAccounts: AccountModel[];
  amount: number | null;
  account: AccountModel | null;
  time: Date;
  /** The form's values when they belong to `loan`; their presence makes this an edit. */
  applied: FormLoanPayment | null;
  storedLoanLeg: TransactionModel | null;
}>();

const emit = defineEmits<{ 'update:loan': [loan: AccountModel]; apply: [payment: FormLoanPayment] }>();

const { t } = useI18n();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { format: formatDate } = useDateLocale();
const { convert: convertCurrency, data: exchangeRates } = useExchangeRates();
const { data: loansData, isPending: isLoansPending } = useLoans();

const isEdit = !!props.applied;
const hasAmount = computed(() => props.amount != null && props.amount > 0);
const isCrossCurrency = computed(() => isLoanCrossCurrency({ account: props.account, loanAccount: props.loan }));
const loanDecimals = computed(() =>
  getCurrencyDecimals({ code: props.loan.currencyCode, meta: props.loan.currencyMeta }),
);
const loanDetails = computed(() => loansData.value?.find((item) => item.id === props.loan.id)?.loanDetails);

const appliedSame = props.applied?.kind === 'same-currency' ? props.applied : null;
const local = ref({
  principal: isCrossCurrency.value ? null : (appliedSame?.principal ?? null),
  interest: appliedSame?.interest ?? null,
  countPrincipalAsSpending: appliedSame?.countPrincipalAsSpending ?? null,
  targetAmount: isCrossCurrency.value && props.applied?.kind === 'cross-currency' ? props.applied.amountApplied : null,
});

const prefillTargetAmount = () => {
  if (!isCrossCurrency.value || local.value.targetAmount != null || props.amount == null) return;
  local.value.targetAmount = convertCurrency({
    amount: Number(props.amount),
    from: props.account!.currencyCode,
    to: props.loan.currencyCode,
  });
};
prefillTargetAmount();
// Rates start as empty placeholder data; fill once they land unless a value is already there.
watch(exchangeRates, prefillTargetAmount);

const {
  principalModel,
  interestModel,
  countPrincipalAsSpending,
  isInterestEstimate,
  breakdown,
  isInterestWithinRemainder,
} = useLoanBreakdown({
  loanDetails,
  currentBalance: () => props.loan.currentBalance,
  decimals: loanDecimals,
  amount: () => props.amount,
  principal: toRef(local.value, 'principal'),
  interest: toRef(local.value, 'interest'),
  countPrincipalAsSpending: toRef(local.value, 'countPrincipalAsSpending'),
  isEdit,
  isCrossCurrency,
  startPrincipalTouched: isEdit,
});

const maxPayment = computed(() =>
  getMaxLoanPayment({
    loanCurrentBalance: props.loan.currentBalance,
    existingLegAmount: props.storedLoanLeg?.accountId === props.loan.id ? props.storedLoanLeg.amount : 0,
  }),
);
const isPreAnchor = computed(() =>
  isLoanPaymentPreAnchor({ paymentDate: props.time, balanceAnchorDate: loanDetails.value?.balanceAnchorDate }),
);

const validationRules = computed(() => {
  const rules = getLoanPaymentRules({
    t,
    amount: () => props.amount,
    minAmount: getSmallestCurrencyUnit({ code: props.loan.currencyCode, meta: props.loan.currencyMeta }),
    maxPayment,
    formattedMaxPayment: () =>
      formatAmountByCurrencyCode({
        amount: maxPayment.value,
        currencyCode: props.loan.currencyCode,
      }),
    decimals: loanDecimals,
    isPreAnchor,
    isInterestWithinRemainder,
  });
  const isCross = isCrossCurrency.value;
  return {
    local: {
      principal: isCross ? NO_LOAN_RULES : rules.principal,
      interest: isCross ? NO_LOAN_RULES : rules.interest,
      targetAmount: isCross ? rules.targetAmount : NO_LOAN_RULES,
    },
  };
});

const { isFormValid, getFieldErrorMessage, touchField } = useFormValidation(
  { local },
  validationRules,
  {},
  {
    customValidationMessages: {
      required: t('dialogs.manageTransaction.form.validation.required'),
      minValue: t('dialogs.manageTransaction.form.validation.minValue'),
    },
  },
);

const apply = () => {
  if (!isFormValid('local')) return;
  emit(
    'apply',
    isCrossCurrency.value
      ? { kind: 'cross-currency', account: props.loan, amountApplied: Number(local.value.targetAmount) }
      : {
          kind: 'same-currency',
          account: props.loan,
          principal: Number(local.value.principal),
          interest: toNumberOrNull({ value: local.value.interest }),
          countPrincipalAsSpending: countPrincipalAsSpending.value,
        },
  );
};

defineExpose({ apply, isLoansPending, hasAmount });

const expenseSummary = computed(() =>
  [
    props.amount != null && props.account
      ? formatAmountByCurrencyCode({ amount: Number(props.amount), currencyCode: props.account.currencyCode })
      : '—',
    props.account?.name,
    formatDate(props.time, 'MMM d, yyyy'),
  ]
    .filter(Boolean)
    .join(' · '),
);
</script>

<template>
  <div class="flex flex-col gap-4 pb-1">
    <AccountSelectField
      :model-value="loan"
      :accounts="loanAccounts"
      :label="$t('dialogs.manageTransaction.loanPayment.loanLabel')"
      :placeholder="$t('dialogs.manageTransaction.loanPayment.loanPlaceholder')"
      :disabled="isLoansPending"
      @update:model-value="(value) => value && emit('update:loan', value)"
    />

    <Callout v-if="!hasAmount" variant="warning" data-test="loan-payment-amount-required">
      {{ $t('dialogs.manageTransaction.loanPayment.amountRequired') }}
    </Callout>

    <template v-else>
      <div>
        <div class="text-muted-foreground text-xs">
          {{ $t('dialogs.manageTransaction.loanPayment.fromThisExpense') }}
        </div>
        <div class="text-sm font-medium" data-test="loan-payment-expense-summary">{{ expenseSummary }}</div>
      </div>

      <InputField
        v-if="isCrossCurrency"
        v-model="local.targetAmount"
        :label="$t('dialogs.manageTransaction.loanPayment.amountAppliedToLoan')"
        :placeholder="$t('dialogs.manageTransaction.loanPayment.amountAppliedPlaceholder')"
        type="number"
        :decimals="loanDecimals"
        only-positive
        :disabled="isLoansPending"
        :error-message="getFieldErrorMessage('local.targetAmount')"
        trailing-icon-css-class="px-2"
        @blur="touchField('local.targetAmount')"
      >
        <template #iconTrailing>
          <CurrencyChip :code="loan.currencyCode" />
        </template>
      </InputField>

      <LoanBreakdownPanel
        v-model:principal="principalModel"
        v-model:interest="interestModel"
        v-model:count-principal-as-spending="countPrincipalAsSpending"
        :breakdown="breakdown"
        :currency-code="loan.currencyCode"
        :decimals="loanDecimals"
        :is-cross-currency="isCrossCurrency"
        :cross-currency-amount="local.targetAmount"
        :is-interest-estimate="isInterestEstimate"
        :disabled="isLoansPending"
        :principal-error="getFieldErrorMessage('local.principal')"
        :interest-error="getFieldErrorMessage('local.interest')"
        @principal-blur="touchField('local.principal')"
        @interest-blur="touchField('local.interest')"
      />
    </template>
  </div>
</template>
