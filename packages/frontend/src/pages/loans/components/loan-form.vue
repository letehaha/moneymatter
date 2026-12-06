<script setup lang="ts">
import { type CreateLoanPayload, type LoanApi, type UpdateLoanPayload } from '@/api/loans';
import HintIcon from '@/components/common/hint-icon.vue';
import AccountSelectField from '@/components/fields/account-select-field.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useFormValidation } from '@/composable/form-validator';
import { useCurrencyDecimalRule } from '@/composable/use-currency-decimal-rule';
import { getCurrencyDecimals, roundToDecimals } from '@/js/helpers/currency-decimals';
import { useAccountsStore, useCurrenciesStore } from '@/stores';
import { LOAN_TYPE, SUPPORTED_LOAN_TYPES } from '@bt/shared/types';
import { between, helpers, integer, maxLength, required } from '@vuelidate/validators';
import { differenceInCalendarMonths, format, isValid, parseISO } from 'date-fns';
import { InfoIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed, reactive } from 'vue';
import { useI18n } from 'vue-i18n';

import FormattedAmountField from '@/components/fields/formatted-amount-field.vue';
import TermMonthsField from './term-months-field.vue';

const MIN_INTEREST_RATE = 0;
// Backend caps at 99.9999; mirrored so server validation only fires for malicious requests.
const MAX_INTEREST_RATE = 99.9999;
const MIN_TERM_MONTHS = 1;
const MAX_TERM_MONTHS = 1200;

const props = withDefaults(
  defineProps<{
    mode?: 'create' | 'edit';
    initialLoan?: LoanApi | null;
    submitting?: boolean;
    /** Required when the submit button lives outside the <form> (e.g. in a dialog footer slot). */
    formId?: string;
  }>(),
  { mode: 'create', initialLoan: null, submitting: false, formId: undefined },
);

const emit = defineEmits<{
  submit: [payload: CreateLoanPayload | UpdateLoanPayload];
}>();

const isEdit = computed(() => props.mode === 'edit');

const { t } = useI18n();
const currenciesStore = useCurrenciesStore();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { baseCurrency, isoCurrenciesVerbose } = storeToRefs(currenciesStore);

const defaultCurrency = computed(
  () =>
    isoCurrenciesVerbose.value.linked.find((i) => i.code === baseCurrency.value?.currencyCode)?.code ??
    isoCurrenciesVerbose.value.linked[0]?.code ??
    '',
);

interface FormState {
  name: string;
  currencyCode: string;
  /** Create: initialBalance (outstanding at creation). Edit: currentBalance. Always a positive decimal – service flips the sign. */
  balance: number | null;
  /** 'yyyy-MM-dd' date the balance correction is "as of". Edit mode only; defaults to today. */
  balanceAsOf: string;
  loanType: LOAN_TYPE;
  originalPrincipal: number | null;
  interestRate: number | null;
  termMonths: number | null;
  startDate: Date;
  minPayment: number | null;
  plannedPayment: number | null;
  paymentDayOfMonth: number | null;
  lenderName: string;
  accountNumber: string;
  securedByAccountId: string | null;
  countPrincipalAsSpending: boolean;
}

const buildInitialState = (): FormState => {
  if (props.initialLoan) {
    const loan = props.initialLoan;
    return {
      name: loan.name,
      currencyCode: loan.currencyCode,
      balance: Math.abs(loan.currentBalance),
      balanceAsOf: format(new Date(), 'yyyy-MM-dd'),
      loanType: loan.loanDetails.loanType,
      originalPrincipal: loan.loanDetails.originalPrincipal,
      interestRate: loan.loanDetails.interestRate,
      termMonths: loan.loanDetails.termMonths,
      startDate: parseISO(loan.loanDetails.startDate),
      minPayment: loan.loanDetails.minPayment,
      plannedPayment: loan.loanDetails.plannedPayment,
      paymentDayOfMonth: loan.loanDetails.paymentDayOfMonth,
      lenderName: loan.loanDetails.lenderName ?? '',
      accountNumber: loan.loanDetails.accountNumber ?? '',
      securedByAccountId: loan.loanDetails.securedByAccountId ?? null,
      countPrincipalAsSpending: loan.loanDetails.countPrincipalAsSpending,
    };
  }
  return {
    name: '',
    currencyCode: String(defaultCurrency.value),
    balance: null,
    balanceAsOf: format(new Date(), 'yyyy-MM-dd'),
    loanType: LOAN_TYPE.mortgage,
    originalPrincipal: null,
    interestRate: null,
    termMonths: null,
    startDate: new Date(),
    minPayment: null,
    plannedPayment: null,
    paymentDayOfMonth: null,
    lenderName: '',
    accountNumber: '',
    securedByAccountId: null,
    countPrincipalAsSpending: true,
  };
};

const form = reactive<FormState>(buildInitialState());
const initialSecuredByAccountId = form.securedByAccountId;

const loanTypeOptions = computed(() =>
  SUPPORTED_LOAN_TYPES.map((value) => ({
    label: t(`loans.types.${value}`),
    value,
  })),
);

const selectedLoanType = computed(() => loanTypeOptions.value.find((o) => o.value === form.loanType) ?? null);

const {
  ownAssetAndVehicleAccounts: collateralOptions,
  accountsRecord,
  isAccountsError,
  isAccountsFetched,
} = storeToRefs(useAccountsStore());

const selectedCollateral = computed(() => {
  const id = form.securedByAccountId;
  if (!id) return null;
  return collateralOptions.value.find((account) => account.id === id) ?? accountsRecord.value[id] ?? null;
});
// An existing link must stay visible while accounts load, fail, or when the linked one isn't offered.
const showCollateralField = computed(
  () => collateralOptions.value.length > 0 || form.securedByAccountId !== null || isAccountsError.value,
);
const collateralPlaceholder = computed(() =>
  form.securedByAccountId && !selectedCollateral.value && isAccountsFetched.value
    ? t('common.transactions.record.hiddenAccount')
    : t('forms.loan.securedByPlaceholder'),
);

const amountDecimals = computed(() => getCurrencyDecimals({ code: form.currencyCode }));
const currencyDecimal = useCurrencyDecimalRule({ decimals: amountDecimals });

// Amortization over what's left: M = B·r·(1+r)^m / ((1+r)^m − 1), where B is the outstanding
// balance and m the months remaining in the term. Interest accrues on the current balance, so for
// an off-schedule loan (extra payments, missed payments, mid-life creation) this yields the payment
// that actually reaches zero by the end of the term — the abolished alternative, original principal
// over the full term, quotes the contractual payment but not "what do I need from here".
// Zero-interest degenerates to B/m. Returns null on missing/non-positive input so the caller can
// hide the hint. On an on-schedule loan both bases produce the same number.
const estimatedMinPayment = computed<number | null>(() => {
  const balance = form.balance ?? form.originalPrincipal;
  const annualRate = form.interestRate;
  const months = form.termMonths;
  if (!balance || balance <= 0) return null;
  if (annualRate == null || annualRate < 0) return null;
  if (!months || months <= 0) return null;

  const elapsedMonths = Math.max(differenceInCalendarMonths(new Date(), form.startDate), 0);
  const remainingMonths = Math.max(months - elapsedMonths, 1);

  if (annualRate === 0) return balance / remainingMonths;

  const r = annualRate / 12 / 100;
  const compound = Math.pow(1 + r, remainingMonths);
  const payment = (balance * r * compound) / (compound - 1);
  if (!Number.isFinite(payment) || payment <= 0) return null;
  return payment;
});

const estimatedMinPaymentLabel = computed(() => {
  if (estimatedMinPayment.value === null) return null;
  return formatAmountByCurrencyCode({ amount: estimatedMinPayment.value, currencyCode: form.currencyCode || 'USD' });
});

const applyEstimatedMinPayment = () => {
  if (estimatedMinPayment.value === null) return;
  // Rounded to the currency's decimals – the field holds a quoted amount, not the raw long-division result.
  form.minPayment = roundToDecimals({ value: estimatedMinPayment.value, decimals: amountDecimals.value });
};

// Balance above principal is legitimate (negative amortization, capitalized interest) — soft heads-up,
// not a validation error. On edit the principal isn't editable, so compare against the stored value.
const referencePrincipal = computed<number | null>(() =>
  isEdit.value ? (props.initialLoan?.loanDetails.originalPrincipal ?? null) : form.originalPrincipal,
);
const balanceExceedsPrincipal = computed(
  () =>
    referencePrincipal.value !== null &&
    form.balance !== null &&
    Number(form.balance) > Number(referencePrincipal.value),
);

// Show the "as of" picker only when the balance actually changed – the server skips the
// correction event entirely for unchanged values, so the field is irrelevant otherwise.
const isBalanceChanged = computed(
  () =>
    isEdit.value && props.initialLoan !== null && Math.abs(props.initialLoan.currentBalance) !== Number(form.balance),
);

// Bridges DateField's Date object and form.balanceAsOf's yyyy-MM-dd string without a separate Date field.
const balanceAsOfDate = computed({
  get: () => parseISO(form.balanceAsOf),
  set: (date: Date) => {
    form.balanceAsOf = format(date, 'yyyy-MM-dd');
  },
});

const positiveMoney = helpers.withMessage(
  () => t('forms.loan.errors.mustBePositive'),
  (v: unknown) => v !== null && v !== undefined && Number(v) > 0,
);

const nonNegativeMoney = helpers.withMessage(
  () => t('forms.loan.errors.mustBeNonNegative'),
  (v: unknown) => v === null || v === undefined || Number(v) >= 0,
);

// Validated against the browser's local date for instant, timezone-correct feedback; the backend
// re-checks with a one-day grace as a clock-skew backstop.
const notInFuture = helpers.withMessage(
  () => t('forms.loan.errors.asOfInFuture'),
  (v: unknown) => typeof v !== 'string' || v <= format(new Date(), 'yyyy-MM-dd'),
);

const startDateNotInFuture = helpers.withMessage(
  () => t('forms.loan.errors.startDateInFuture'),
  (v: unknown) => !(v instanceof Date) || !isValid(v) || format(v, 'yyyy-MM-dd') <= format(new Date(), 'yyyy-MM-dd'),
);

const currencyDecimalRule = helpers.withMessage(() => currencyDecimal.message.value, currencyDecimal.rule.value);

const validationRules = {
  name: { required: helpers.withMessage(() => t('forms.loan.errors.required'), required), maxLength: maxLength(200) },
  currencyCode: { required: helpers.withMessage(() => t('forms.loan.errors.required'), required) },
  balance: {
    required: helpers.withMessage(() => t('forms.loan.errors.required'), required),
    nonNegative: nonNegativeMoney,
    currencyDecimal: currencyDecimalRule,
  },
  balanceAsOf: { notInFuture },
  startDate: { notInFuture: startDateNotInFuture },
  originalPrincipal: {
    required: helpers.withMessage(() => t('forms.loan.errors.required'), required),
    positive: positiveMoney,
    currencyDecimal: currencyDecimalRule,
  },
  interestRate: {
    required: helpers.withMessage(() => t('forms.loan.errors.required'), required),
    between: helpers.withMessage(
      () => t('forms.loan.errors.interestRateRange'),
      between(MIN_INTEREST_RATE, MAX_INTEREST_RATE),
    ),
  },
  termMonths: {
    integer,
    between: helpers.withMessage(
      () => t('forms.loan.errors.termRange'),
      (v: unknown) => v === null || v === undefined || (Number(v) >= MIN_TERM_MONTHS && Number(v) <= MAX_TERM_MONTHS),
    ),
  },
  minPayment: { nonNegative: nonNegativeMoney, currencyDecimal: currencyDecimalRule },
  plannedPayment: { nonNegative: nonNegativeMoney, currencyDecimal: currencyDecimalRule },
  paymentDayOfMonth: {
    integer,
    range: helpers.withMessage(
      () => t('forms.loan.errors.paymentDayRange'),
      (v: unknown) => v === null || v === undefined || (Number(v) >= 1 && Number(v) <= 31),
    ),
  },
  lenderName: { maxLength: maxLength(200) },
  accountNumber: { maxLength: maxLength(100) },
};

const { isFormValid, getFieldErrorMessage, touchField } = useFormValidation({ form }, { form: validationRules });

const submit = () => {
  if (props.submitting) return;
  if (!isFormValid()) return;

  const commonFields = {
    name: form.name.trim(),
    interestRate: Number(form.interestRate),
    termMonths: form.termMonths === null ? null : Number(form.termMonths),
    startDate: format(form.startDate, 'yyyy-MM-dd'),
    minPayment: form.minPayment === null ? null : Number(form.minPayment),
    plannedPayment: form.plannedPayment === null ? null : Number(form.plannedPayment),
    paymentDayOfMonth: form.paymentDayOfMonth === null ? null : Number(form.paymentDayOfMonth),
    lenderName: form.lenderName.trim() || null,
    accountNumber: form.accountNumber.trim() || null,
    securedByAccountId: form.securedByAccountId,
  };

  if (isEdit.value) {
    const payload: UpdateLoanPayload = { ...commonFields };
    // The link can be changed or cleared outside this form; resending an untouched one would overwrite that.
    if (form.securedByAccountId === initialSecuredByAccountId) delete payload.securedByAccountId;
    // Sent only on change: the dialog asks whether to rewrite existing payments when it is present.
    if (form.countPrincipalAsSpending !== props.initialLoan?.loanDetails.countPrincipalAsSpending) {
      payload.countPrincipalAsSpending = form.countPrincipalAsSpending;
    }
    // `currentBalance` triggers a manual balance correction (appends a timeline event server-side) –
    // only send it when actually changed. `currentBalanceAsOf` travels with it.
    const balance = Number(form.balance);
    if (!props.initialLoan || Math.abs(props.initialLoan.currentBalance) !== balance) {
      payload.currentBalance = balance;
      payload.currentBalanceAsOf = form.balanceAsOf;
    }
    emit('submit', payload);
    return;
  }

  const payload: CreateLoanPayload = {
    ...commonFields,
    currencyCode: form.currencyCode,
    initialBalance: Number(form.balance),
    loanType: form.loanType,
    originalPrincipal: Number(form.originalPrincipal),
    countPrincipalAsSpending: form.countPrincipalAsSpending,
  };

  emit('submit', payload);
};
</script>

<template>
  <form :id="formId" class="@container/loan-form grid gap-6" @submit.prevent="submit">
    <InputField
      v-model="form.name"
      :label="$t('forms.loan.nameLabel')"
      :placeholder="$t('forms.loan.namePlaceholder')"
      :error-message="getFieldErrorMessage('form.name')"
      @blur="touchField('form.name')"
    />

    <SelectField
      v-if="!isEdit"
      :model-value="selectedLoanType"
      :values="loanTypeOptions"
      label-key="label"
      value-key="value"
      :label="$t('forms.loan.loanTypeLabel')"
      :placeholder="$t('forms.loan.loanTypePlaceholder')"
      @update:model-value="(v) => v && (form.loanType = v.value)"
    />

    <CurrencySelectField
      v-if="!isEdit"
      v-model="form.currencyCode"
      :currencies="isoCurrenciesVerbose.linked"
      :label="$t('forms.loan.currencyLabel')"
      :placeholder="$t('forms.loan.currencyPlaceholder')"
    />

    <div class="grid grid-cols-1 items-end gap-4 @sm/loan-form:grid-cols-2">
      <FormattedAmountField
        v-if="!isEdit"
        v-model="form.originalPrincipal"
        :decimals="amountDecimals"
        :label="$t('forms.loan.originalPrincipalLabel')"
        :placeholder="$t('forms.loan.originalPrincipalPlaceholder')"
        :error-message="getFieldErrorMessage('form.originalPrincipal')"
        @blur="touchField('form.originalPrincipal')"
      />
      <FormattedAmountField
        v-model="form.balance"
        :decimals="amountDecimals"
        :label="isEdit ? $t('forms.loan.currentBalanceLabel') : $t('forms.loan.initialBalanceLabel')"
        :placeholder="$t('forms.loan.initialBalancePlaceholder')"
        :error-message="getFieldErrorMessage('form.balance')"
        @blur="touchField('form.balance')"
      />
      <p v-if="balanceExceedsPrincipal" class="text-warning-text -mt-2 text-xs @sm/loan-form:col-span-2">
        {{ $t('forms.loan.balanceExceedsPrincipalWarning') }}
      </p>
    </div>

    <DateField
      v-if="isBalanceChanged"
      v-model="balanceAsOfDate"
      :label="$t('forms.loan.balanceAsOfLabel')"
      :placeholder="$t('forms.loan.balanceAsOfPlaceholder')"
      :calendar-options="{ minDate: form.startDate, maxDate: new Date() }"
      :error-message="getFieldErrorMessage('form.balanceAsOf')"
    />

    <div class="grid grid-cols-1 items-end gap-4 @sm/loan-form:grid-cols-2">
      <InputField
        v-model="form.interestRate"
        type="number"
        :label="$t('forms.loan.interestRateLabel')"
        :placeholder="$t('forms.loan.interestRatePlaceholder')"
        :error-message="getFieldErrorMessage('form.interestRate')"
        @blur="touchField('form.interestRate')"
      />
      <TermMonthsField
        v-model="form.termMonths"
        :label="$t('forms.loan.termMonthsLabel')"
        :placeholder="$t('forms.loan.termMonthsPlaceholder')"
        :error-message="getFieldErrorMessage('form.termMonths')"
        @blur="touchField('form.termMonths')"
      />
    </div>

    <DateField
      v-model="form.startDate"
      :label="$t('forms.loan.startDateLabel')"
      :placeholder="$t('forms.loan.startDatePlaceholder')"
      :calendar-options="{ maxDate: new Date() }"
      :error-message="getFieldErrorMessage('form.startDate')"
    >
      <template #label-after>
        <HintIcon :content="$t('forms.loan.startDateTooltip')" />
      </template>
    </DateField>

    <div class="grid grid-cols-1 items-end gap-4 @sm/loan-form:grid-cols-2">
      <InputField
        v-model="form.plannedPayment"
        type="number"
        :decimals="amountDecimals"
        :label="$t('forms.loan.plannedPaymentLabel')"
        :placeholder="$t('forms.loan.plannedPaymentPlaceholder')"
        :error-message="getFieldErrorMessage('form.plannedPayment')"
        @blur="touchField('form.plannedPayment')"
      >
        <template #label-after>
          <HintIcon :content="$t('loans.detail.plannedPaymentHint')" />
        </template>
      </InputField>
      <InputField
        v-model="form.minPayment"
        type="number"
        :decimals="amountDecimals"
        :label="$t('forms.loan.minPaymentLabel')"
        :placeholder="$t('forms.loan.minPaymentPlaceholder')"
        :error-message="getFieldErrorMessage('form.minPayment')"
        @blur="touchField('form.minPayment')"
      >
        <template v-if="estimatedMinPaymentLabel" #label-right>
          <DesktopOnlyTooltip :content="$t('forms.loan.minPaymentEstimateTooltip')" side="top">
            <UiButton
              type="button"
              variant="link"
              size="sm"
              class="text-muted-foreground inline-flex h-auto max-w-full items-center gap-1 p-0 text-xs font-normal whitespace-nowrap no-underline"
              :aria-label="$t('forms.loan.minPaymentApplyEstimateAriaLabel')"
              @click="applyEstimatedMinPayment"
            >
              <InfoIcon class="size-3 shrink-0" />
              <span class="truncate hover:underline">{{ estimatedMinPaymentLabel }}</span>
            </UiButton>
          </DesktopOnlyTooltip>
        </template>
      </InputField>
    </div>

    <InputField
      v-model="form.paymentDayOfMonth"
      type="number"
      :label="$t('forms.loan.paymentDayLabel')"
      :placeholder="$t('forms.loan.paymentDayPlaceholder')"
      :error-message="getFieldErrorMessage('form.paymentDayOfMonth')"
      @blur="touchField('form.paymentDayOfMonth')"
    />

    <AccountSelectField
      v-if="showCollateralField"
      :model-value="selectedCollateral"
      :accounts="collateralOptions"
      clearable
      :label="$t('forms.loan.securedByLabel')"
      :placeholder="collateralPlaceholder"
      @update:model-value="(account) => (form.securedByAccountId = account?.id ?? null)"
    />

    <div class="grid grid-cols-1 items-end gap-4 @sm/loan-form:grid-cols-2">
      <InputField
        v-model="form.lenderName"
        :label="$t('forms.loan.lenderNameLabel')"
        :placeholder="$t('forms.loan.lenderNamePlaceholder')"
        :error-message="getFieldErrorMessage('form.lenderName')"
        @blur="touchField('form.lenderName')"
      />
      <InputField
        v-model="form.accountNumber"
        :label="$t('forms.loan.accountNumberLabel')"
        :placeholder="$t('forms.loan.accountNumberPlaceholder')"
        :error-message="getFieldErrorMessage('form.accountNumber')"
        @blur="touchField('form.accountNumber')"
      />
    </div>

    <div class="flex items-center gap-2">
      <label class="flex cursor-pointer items-center gap-3">
        <Checkbox v-model="form.countPrincipalAsSpending" />
        <span class="text-sm leading-none font-medium">{{ $t('forms.loan.countPrincipalAsSpendingLabel') }}</span>
      </label>
      <HintIcon :content="$t('forms.loan.countPrincipalAsSpendingHint')" />
    </div>
  </form>
</template>
