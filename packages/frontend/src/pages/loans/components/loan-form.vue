<script lang="ts">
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
  fixedPrincipal: number | null;
  paymentDayOfMonth: number | null;
  lenderName: string;
  accountNumber: string;
  securedByAccountId: string | null;
  countPrincipalAsSpending: boolean;
  paymentTagIds: string[];
  defaultCategoryId: string | null;
}

/** Create mode walks through these one at a time; edit mode shows them all on one page. */
export const LOAN_FORM_STEPS = [
  { key: 'basics', fields: ['name'] },
  { key: 'amount', fields: ['currencyCode', 'originalPrincipal', 'balance', 'balanceAsOf'] },
  {
    key: 'schedule',
    fields: [
      'interestRate',
      'termMonths',
      'startDate',
      'plannedPayment',
      'fixedPrincipal',
      'minPayment',
      'paymentDayOfMonth',
    ],
  },
  { key: 'spending', fields: ['lenderName', 'accountNumber'] },
] as const satisfies readonly { key: string; fields: readonly (keyof FormState)[] }[];
</script>

<script setup lang="ts">
import { type CreateLoanPayload, type LoanApi, type UpdateLoanPayload } from '@/api/loans';
import HintIcon from '@/components/common/hint-icon.vue';
import RichText from '@/components/common/rich-text';
import AccountSelectField from '@/components/fields/account-select-field.vue';
import CategorySelectField from '@/components/fields/category-select-field.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import TagSelectField from '@/components/fields/tag-select-field.vue';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Label } from '@/components/lib/ui/label';
import * as Popover from '@/components/lib/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/lib/ui/radio-group';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useFormValidation } from '@/composable/form-validator';
import { useCurrencyDecimalRule } from '@/composable/use-currency-decimal-rule';
import { getCurrencyDecimals } from '@/js/helpers/currency-decimals';
import WizardStepper from '@/components/common/wizard-stepper.vue';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import { getLoanTypeIcon, getLoanTypeTintedChipClass } from '@/components/common/loan-type-presentation';
import { computePaidOffPercent, computePaymentSplit } from '@/pages/loans/utils/loan-form-preview';
import { computeMinimumPaymentFromTerm } from '@/common/utils/loan-payoff-schedule';
import { useAccountsStore, useCategoriesStore, useCurrenciesStore, useTagsStore, useUserStore } from '@/stores';
import { findFirstFormattedCategory } from '@/stores/categories/helpers';
import { LOAN_TYPE, SUPPORTED_LOAN_TYPES } from '@bt/shared/types';
import { between, helpers, integer, maxLength, required } from '@vuelidate/validators';
import { differenceInCalendarMonths, format, isValid, parseISO } from 'date-fns';
import { CheckIcon, InfoIcon, PlusIcon } from '@lucide/vue';
import { xor } from 'lodash-es';
import { RadioGroupItem as TileRadioItem } from 'reka-ui';
import { storeToRefs } from 'pinia';
import { computed, reactive, ref } from 'vue';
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

const step = defineModel<number>('step', { default: 1 });
const stepperSteps = LOAN_FORM_STEPS.map(({ key }) => ({ key, labelKey: `forms.loan.wizard.steps.${key}` }));
const completedStepKeys = computed(() => new Set(LOAN_FORM_STEPS.slice(0, step.value - 1).map(({ key }) => key)));
// A double click on Continue would otherwise run the next step's validation or create the loan.
const STEP_SUBMIT_COOLDOWN_MS = 500;
let stepChangedAt = 0;

const isEdit = computed(() => props.mode === 'edit');
const isStepVisible = (n: number) => isEdit.value || step.value === n;

const { t } = useI18n();
const currenciesStore = useCurrenciesStore();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { baseCurrency, isoCurrenciesVerbose } = storeToRefs(currenciesStore);
const tagsStore = useTagsStore();
const loadTags = async () => {
  try {
    await tagsStore.loadTags();
  } catch (error) {
    captureException({ error, context: { source: 'loanForm.loadTags' } });
  }
};
if (!tagsStore.isFetched && !tagsStore.isLoading) loadTags();

const defaultCurrency = computed(
  () =>
    isoCurrenciesVerbose.value.linked.find((i) => i.code === baseCurrency.value?.currencyCode)?.code ??
    isoCurrenciesVerbose.value.linked[0]?.code ??
    '',
);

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
      fixedPrincipal: loan.loanDetails.fixedPrincipal,
      paymentDayOfMonth: loan.loanDetails.paymentDayOfMonth,
      lenderName: loan.loanDetails.lenderName ?? '',
      accountNumber: loan.loanDetails.accountNumber ?? '',
      securedByAccountId: loan.loanDetails.securedByAccountId ?? null,
      countPrincipalAsSpending: loan.loanDetails.countPrincipalAsSpending,
      paymentTagIds: [...loan.loanDetails.paymentTagIds],
      defaultCategoryId: loan.loanDetails.defaultCategoryId ?? null,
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
    fixedPrincipal: null,
    paymentDayOfMonth: null,
    lenderName: '',
    accountNumber: '',
    securedByAccountId: null,
    countPrincipalAsSpending: true,
    paymentTagIds: [],
    defaultCategoryId: null,
  };
};

const form = reactive<FormState>(buildInitialState());
const initialSecuredByAccountId = form.securedByAccountId;
const initialBalanceAsOf = form.balanceAsOf;

const loanTypeOptions = computed(() =>
  SUPPORTED_LOAN_TYPES.map((value) => ({
    label: t(`loans.types.${value}`),
    value,
  })),
);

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
const toNumberOrNull = (value: number | string | null) => (value === null || value === '' ? null : Number(value));
const money = (amount: number) => formatAmountByCurrencyCode({ amount, currencyCode: form.currencyCode });
const currencyDecimal = useCurrencyDecimalRule({ decimals: amountDecimals });

// Amortizes the outstanding balance over the months left, not the original principal over the full
// term: that gives the payment that actually reaches zero from here on an off-schedule loan.
const estimatedMinPayment = computed<number | null>(() => {
  const balance = toNumberOrNull(form.balance) ?? toNumberOrNull(form.originalPrincipal);
  const interestRate = toNumberOrNull(form.interestRate);
  if (balance === null || interestRate === null || interestRate < 0 || !form.termMonths) return null;
  const elapsedMonths = Math.max(differenceInCalendarMonths(new Date(), form.startDate), 0);
  return computeMinimumPaymentFromTerm({
    principal: balance,
    interestRate,
    termMonths: Math.max(Number(form.termMonths) - elapsedMonths, 1),
    decimals: amountDecimals.value,
  });
});

const estimatedMinPaymentLabel = computed(() =>
  estimatedMinPayment.value === null ? null : money(estimatedMinPayment.value),
);

const applyEstimatedMinPayment = () => {
  if (estimatedMinPayment.value !== null) form.minPayment = estimatedMinPayment.value;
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

const paidOffPercent = computed(() =>
  computePaidOffPercent({
    principal: toNumberOrNull(referencePrincipal.value),
    balance: toNumberOrNull(form.balance),
  }),
);

const previewBalance = computed(() => toNumberOrNull(form.balance) ?? toNumberOrNull(form.originalPrincipal));
const previewPayment = computed(
  () => toNumberOrNull(form.plannedPayment) || toNumberOrNull(form.minPayment) || estimatedMinPayment.value,
);

const paymentSplit = computed(() => {
  const balance = previewBalance.value;
  const payment = previewPayment.value ?? 0;
  const fixedPrincipal = toNumberOrNull(form.fixedPrincipal) || null;
  const interestRate = toNumberOrNull(form.interestRate);
  if (!balance || balance <= 0 || interestRate === null || interestRate < 0) return null;
  if (fixedPrincipal === null && payment <= 0) return null;
  return computePaymentSplit({ balance, interestRate, payment, fixedPrincipal, decimals: amountDecimals.value });
});

const spendingChoice = computed(() => (form.countPrincipalAsSpending ? 'whole' : 'interest'));

const spendingOptions = computed(() => [
  {
    value: 'whole',
    title: t('forms.loan.wizard.spending.wholeTitle'),
    description: t('forms.loan.wizard.spending.wholeDescription'),
  },
  {
    value: 'interest',
    title: t('forms.loan.wizard.spending.interestTitle'),
    description: t('forms.loan.wizard.spending.interestDescription'),
  },
]);

const { formattedCategories } = storeToRefs(useCategoriesStore());
const { user } = storeToRefs(useUserStore());
const findCategory = ({ id }: { id: string | null | undefined }) =>
  findFirstFormattedCategory({ categories: formattedCategories.value, ids: [id] });
const selectedDefaultCategory = computed(() => findCategory({ id: form.defaultCategoryId }));
const appDefaultCategory = computed(() => findCategory({ id: user.value?.defaultCategoryId }));

const showExtraDetails = ref(isEdit.value || Boolean(form.lenderName || form.accountNumber));

// Create offers the picker even with nothing to pick, so people learn they can link an asset later.
const isCollateralUnavailable = computed(
  () =>
    !isEdit.value &&
    isAccountsFetched.value &&
    !isAccountsError.value &&
    collateralOptions.value.length === 0 &&
    !form.securedByAccountId,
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
  fixedPrincipal: { nonNegative: nonNegativeMoney, currencyDecimal: currencyDecimalRule },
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

// Every field is checked (no short-circuit) so each one shows its error at once.
const isStepValid = (index: number) =>
  LOAN_FORM_STEPS[index]!.fields.map((field) => isFormValid(`form.${field}`)).every(Boolean);

const submit = () => {
  if (props.submitting) return;
  if (!isEdit.value && Date.now() - stepChangedAt < STEP_SUBMIT_COOLDOWN_MS) return;

  if (!isEdit.value && step.value < LOAN_FORM_STEPS.length) {
    if (!isStepValid(step.value - 1)) return;
    step.value += 1;
    stepChangedAt = Date.now();
    return;
  }

  if (!isFormValid()) {
    if (!isEdit.value) {
      const firstInvalid = LOAN_FORM_STEPS.findIndex((_, index) => !isStepValid(index));
      if (firstInvalid !== -1) step.value = firstInvalid + 1;
    }
    return;
  }

  const commonFields = {
    name: form.name.trim(),
    interestRate: Number(form.interestRate),
    termMonths: toNumberOrNull(form.termMonths),
    startDate: format(form.startDate, 'yyyy-MM-dd'),
    minPayment: toNumberOrNull(form.minPayment),
    plannedPayment: toNumberOrNull(form.plannedPayment),
    fixedPrincipal: toNumberOrNull(form.fixedPrincipal) || null,
    paymentDayOfMonth: toNumberOrNull(form.paymentDayOfMonth),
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
    if (xor(form.paymentTagIds, props.initialLoan?.loanDetails.paymentTagIds ?? []).length > 0) {
      payload.paymentTagIds = form.paymentTagIds;
    }
    if (form.defaultCategoryId !== (props.initialLoan?.loanDetails.defaultCategoryId ?? null)) {
      payload.defaultCategoryId = form.defaultCategoryId;
    }
    // `currentBalance` triggers a manual balance correction (appends a timeline event server-side), so it is
    // sent only when the amount or its as-of date changed. A date-only change resends the same amount to re-anchor.
    const balance = Number(form.balance);
    const isBalanceChanged = !props.initialLoan || Math.abs(props.initialLoan.currentBalance) !== balance;
    if (isBalanceChanged || form.balanceAsOf !== initialBalanceAsOf) {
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
    paymentTagIds: form.paymentTagIds,
    defaultCategoryId: form.defaultCategoryId,
  };

  emit('submit', payload);
};
</script>

<template>
  <form :id="formId" novalidate class="@container/loan-form grid min-h-60 content-start gap-6" @submit.prevent="submit">
    <WizardStepper
      v-if="!isEdit"
      bare
      :steps="stepperSteps"
      :current-step-key="LOAN_FORM_STEPS[step - 1]!.key"
      :completed-step-keys="completedStepKeys"
      @navigate="(key) => (step = LOAN_FORM_STEPS.findIndex((item) => item.key === key) + 1)"
    />

    <section v-show="isStepVisible(1)" class="grid gap-5">
      <h3 v-if="isEdit" class="text-sm font-semibold">{{ $t('forms.loan.wizard.steps.basics') }}</h3>
      <div v-else>
        <h3 class="text-lg font-semibold">{{ $t('forms.loan.wizard.basicsTitle') }}</h3>
        <p class="text-muted-foreground text-sm">{{ $t('forms.loan.wizard.basicsSubtitle') }}</p>
      </div>

      <RadioGroup
        v-if="!isEdit"
        v-model="form.loanType"
        :aria-label="$t('forms.loan.wizard.basicsTitle')"
        class="grid grid-cols-2 gap-2 @lg/loan-form:grid-cols-4"
      >
        <TileRadioItem
          v-for="option in loanTypeOptions"
          :key="option.value"
          :value="option.value"
          class="border-input focus-visible:ring-ring/25 data-[state=unchecked]:hover:bg-hover data-[state=checked]:border-primary data-[state=checked]:bg-primary/15 relative flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border bg-(--button-outline-background) px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:outline-hidden data-[state=checked]:font-medium"
        >
          <span
            :class="
              cn(
                'flex size-7 shrink-0 items-center justify-center rounded-lg',
                getLoanTypeTintedChipClass({ loanType: option.value }),
              )
            "
          >
            <component :is="getLoanTypeIcon({ loanType: option.value })" class="size-4" />
          </span>
          <span class="min-w-0 flex-1 leading-tight wrap-break-word">{{ option.label }}</span>
          <span
            v-if="form.loanType === option.value"
            class="bg-primary text-primary-foreground absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full"
          >
            <CheckIcon class="size-3" />
          </span>
        </TileRadioItem>
      </RadioGroup>

      <InputField
        v-model="form.name"
        :label="$t('forms.loan.nameLabel')"
        :placeholder="$t('forms.loan.namePlaceholder')"
        :error-message="getFieldErrorMessage('form.name')"
        error-placement="absolute"
        @blur="touchField('form.name')"
      />

      <div v-if="!isEdit || showCollateralField" class="grid gap-1.5">
        <AccountSelectField
          :model-value="selectedCollateral"
          :accounts="collateralOptions"
          clearable
          :disabled="isCollateralUnavailable"
          :label="$t('forms.loan.securedByLabel')"
          :placeholder="
            isCollateralUnavailable ? $t('forms.loan.wizard.securedByEmptyPlaceholder') : collateralPlaceholder
          "
          @update:model-value="(account) => (form.securedByAccountId = account?.id ?? null)"
        />
        <p class="text-muted-foreground text-xs">
          {{
            isCollateralUnavailable ? $t('forms.loan.wizard.securedByEmptyHint') : $t('forms.loan.wizard.securedByHint')
          }}
        </p>
      </div>
    </section>

    <section v-show="isStepVisible(2)" class="grid gap-5">
      <h3 v-if="isEdit" class="text-sm font-semibold">{{ $t('forms.loan.wizard.steps.amount') }}</h3>
      <div v-else>
        <h3 class="text-lg font-semibold">{{ $t('forms.loan.wizard.amountTitle') }}</h3>
        <p class="text-muted-foreground text-sm">{{ $t('forms.loan.wizard.amountSubtitle') }}</p>
      </div>

      <div
        :class="
          cn(
            'grid grid-cols-1 items-end gap-x-4 gap-y-5',
            isEdit ? '' : '@lg/loan-form:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]',
          )
        "
      >
        <CurrencySelectField
          v-if="!isEdit"
          compact
          v-model="form.currencyCode"
          :currencies="isoCurrenciesVerbose.linked"
          :label="$t('forms.loan.currencyLabel')"
          :placeholder="$t('forms.loan.currencyPlaceholder')"
          :error-message="getFieldErrorMessage('form.currencyCode')"
        />
        <FormattedAmountField
          v-if="!isEdit"
          v-model="form.originalPrincipal"
          :decimals="amountDecimals"
          :label="$t('forms.loan.originalPrincipalLabel')"
          :placeholder="$t('forms.loan.originalPrincipalPlaceholder')"
          :error-message="getFieldErrorMessage('form.originalPrincipal')"
          error-placement="absolute"
          @blur="touchField('form.originalPrincipal')"
        />
        <FormattedAmountField
          v-model="form.balance"
          :decimals="amountDecimals"
          :label="isEdit ? $t('forms.loan.currentBalanceLabel') : $t('forms.loan.initialBalanceLabel')"
          :placeholder="$t('forms.loan.initialBalancePlaceholder')"
          :error-message="getFieldErrorMessage('form.balance')"
          error-placement="absolute"
          @blur="touchField('form.balance')"
        />
      </div>
      <p v-if="balanceExceedsPrincipal" class="text-warning-text text-xs">
        {{ $t('forms.loan.balanceExceedsPrincipalWarning') }}
      </p>

      <div v-if="isEdit" class="grid gap-1.5">
        <DateField
          v-model="balanceAsOfDate"
          :label="$t('forms.loan.balanceAsOfLabel')"
          :placeholder="$t('forms.loan.balanceAsOfPlaceholder')"
          :calendar-options="{ minDate: form.startDate, maxDate: new Date() }"
          :error-message="getFieldErrorMessage('form.balanceAsOf')"
        />
        <p class="text-muted-foreground text-xs">{{ $t('forms.loan.balanceAsOfHint') }}</p>
      </div>

      <div
        v-if="paidOffPercent !== null && !balanceExceedsPrincipal"
        class="bg-muted/30 flex items-baseline justify-between gap-2 rounded-xl border p-4"
      >
        <strong class="text-app-income-color text-2xl tabular-nums">{{ Math.round(paidOffPercent) }}%</strong>
        <span class="text-muted-foreground text-sm">{{ $t('forms.loan.wizard.paidOffSoFar') }}</span>
      </div>
    </section>

    <section v-show="isStepVisible(3)" class="grid gap-5">
      <h3 v-if="isEdit" class="text-sm font-semibold">{{ $t('forms.loan.wizard.steps.schedule') }}</h3>
      <div v-else>
        <h3 class="text-lg font-semibold">{{ $t('forms.loan.wizard.scheduleTitle') }}</h3>
        <p class="text-muted-foreground text-sm">{{ $t('forms.loan.wizard.scheduleSubtitle') }}</p>
      </div>

      <div class="grid gap-2.5">
        <span class="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          {{ $t('forms.loan.wizard.termsGroup') }}
        </span>
        <div class="grid grid-cols-1 items-end gap-x-4 gap-y-5 @lg/loan-form:grid-cols-3">
          <InputField
            v-model="form.interestRate"
            type="number"
            only-positive
            :label="$t('forms.loan.interestRateLabel')"
            :placeholder="$t('forms.loan.interestRatePlaceholder')"
            :error-message="getFieldErrorMessage('form.interestRate')"
            error-placement="absolute"
            @blur="touchField('form.interestRate')"
          >
            <template #iconTrailing>
              <span class="text-muted-foreground text-sm">%</span>
            </template>
          </InputField>
          <TermMonthsField
            v-model="form.termMonths"
            :label="$t('forms.loan.termMonthsLabel')"
            :placeholder="$t('forms.loan.termMonthsPlaceholder')"
            :error-message="getFieldErrorMessage('form.termMonths')"
            error-placement="absolute"
            @blur="touchField('form.termMonths')"
          />
          <DateField
            v-model="form.startDate"
            :label="$t('forms.loan.startDateLabel')"
            :placeholder="$t('forms.loan.startDatePlaceholder')"
            :calendar-options="{ maxDate: new Date() }"
            :error-message="getFieldErrorMessage('form.startDate')"
            error-placement="absolute"
          >
            <template #label-after>
              <HintIcon :content="$t('forms.loan.startDateTooltip')" />
            </template>
          </DateField>
        </div>
      </div>

      <div class="grid gap-2.5">
        <span class="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
          {{ $t('forms.loan.wizard.paymentsGroup') }}
        </span>
        <div class="grid grid-cols-1 items-end gap-x-4 gap-y-5 @lg/loan-form:grid-cols-2">
          <InputField
            v-model="form.plannedPayment"
            type="number"
            only-positive
            :decimals="amountDecimals"
            :label="$t('forms.loan.plannedPaymentLabel')"
            :placeholder="$t('forms.loan.plannedPaymentPlaceholder')"
            :error-message="getFieldErrorMessage('form.plannedPayment')"
            error-placement="absolute"
            @blur="touchField('form.plannedPayment')"
          >
            <template #label-after>
              <HintIcon :content="$t('loans.detail.plannedPaymentHint')" />
            </template>
          </InputField>
          <InputField
            v-model="form.fixedPrincipal"
            type="number"
            only-positive
            :decimals="amountDecimals"
            :label="$t('forms.loan.fixedPrincipalLabel')"
            :placeholder="$t('forms.loan.fixedPrincipalPlaceholder')"
            :error-message="getFieldErrorMessage('form.fixedPrincipal')"
            error-placement="absolute"
            @blur="touchField('form.fixedPrincipal')"
          >
            <template #label-after>
              <HintIcon :content="$t('forms.loan.fixedPrincipalHint')" />
            </template>
          </InputField>
          <InputField
            v-model="form.minPayment"
            type="number"
            only-positive
            :decimals="amountDecimals"
            :label="$t('forms.loan.minPaymentLabel')"
            :placeholder="$t('forms.loan.minPaymentPlaceholder')"
            :error-message="getFieldErrorMessage('form.minPayment')"
            error-placement="absolute"
            @blur="touchField('form.minPayment')"
          >
            <template v-if="estimatedMinPaymentLabel" #label-right>
              <DesktopOnlyTooltip :content="$t('forms.loan.minPaymentEstimateTooltip')" side="top">
                <UiButton
                  type="button"
                  variant="link"
                  size="sm"
                  class="text-primary-text inline-flex h-auto max-w-full items-center gap-1 p-0 text-xs font-normal whitespace-nowrap no-underline"
                  :aria-label="$t('forms.loan.minPaymentApplyEstimateAriaLabel')"
                  @click="applyEstimatedMinPayment"
                >
                  <InfoIcon class="size-3 shrink-0" />
                  <span class="truncate hover:underline">{{ estimatedMinPaymentLabel }}</span>
                </UiButton>
              </DesktopOnlyTooltip>
            </template>
          </InputField>
          <InputField
            v-model="form.paymentDayOfMonth"
            type="number"
            only-positive
            :label="$t('forms.loan.paymentDayLabel')"
            :placeholder="$t('forms.loan.paymentDayPlaceholder')"
            :error-message="getFieldErrorMessage('form.paymentDayOfMonth')"
            error-placement="absolute"
            @blur="touchField('form.paymentDayOfMonth')"
          />
        </div>
      </div>
    </section>

    <section v-show="isStepVisible(4)" class="grid gap-5">
      <h3 v-if="isEdit" class="text-sm font-semibold">{{ $t('forms.loan.wizard.steps.spending') }}</h3>
      <div v-else>
        <h3 class="text-lg font-semibold">{{ $t('forms.loan.wizard.spendingTitle') }}</h3>
        <p class="text-muted-foreground text-sm">
          {{ $t('forms.loan.wizard.spendingSubtitle') }}
          <Popover.Popover>
            <Popover.PopoverTrigger as-child>
              <UiButton type="button" variant="link" class="h-auto p-0 text-sm">
                {{ $t('forms.loan.wizard.spending.howItWorks') }}
              </UiButton>
            </Popover.PopoverTrigger>
            <Popover.PopoverContent
              class="grid w-[min(36rem,calc(100vw-2rem))] gap-2 text-sm [&_li]:mt-1 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-4"
            >
              <RichText :html="$t('forms.loan.wizard.spending.howItWorksDetails')" />
            </Popover.PopoverContent>
          </Popover.Popover>
        </p>
      </div>

      <RadioGroup
        :model-value="spendingChoice"
        :aria-label="$t('forms.loan.wizard.spendingTitle')"
        class="gap-2"
        @update:model-value="(value) => (form.countPrincipalAsSpending = value === 'whole')"
      >
        <div
          v-for="option in spendingOptions"
          :key="option.value"
          :class="
            cn(
              'rounded-lg border',
              spendingChoice === option.value ? 'border-primary bg-primary/5' : 'border-border hover:bg-hover',
            )
          "
        >
          <Label :for="`loan-spending-${option.value}`" class="flex cursor-pointer items-start gap-3 p-4 font-normal">
            <RadioGroupItem :id="`loan-spending-${option.value}`" :value="option.value" class="mt-0.5" />
            <span class="grid min-w-0 flex-1 gap-1">
              <span class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-sm font-medium">{{ option.title }}</span>
                <span v-if="paymentSplit" class="flex overflow-hidden rounded-md text-xs font-semibold">
                  <span class="bg-app-expense-color/15 text-app-expense-color px-2 py-1">
                    {{
                      $t('forms.loan.wizard.spending.spendingAmount', {
                        amount: money(
                          option.value === 'whole'
                            ? paymentSplit.interest + paymentSplit.principal
                            : paymentSplit.interest,
                        ),
                      })
                    }}
                  </span>
                  <span
                    v-if="option.value === 'interest'"
                    class="bg-app-income-color/15 text-app-income-color px-2 py-1"
                  >
                    {{ $t('forms.loan.wizard.spending.toLoanAmount', { amount: money(paymentSplit.principal) }) }}
                  </span>
                </span>
              </span>
              <span class="text-muted-foreground text-sm">{{ option.description }}</span>
            </span>
          </Label>
        </div>
      </RadioGroup>

      <div class="grid gap-1.5">
        <TagSelectField v-model="form.paymentTagIds" :label="$t('forms.loan.wizard.spending.paymentTagsLabel')" />
        <p class="text-muted-foreground text-sm">{{ $t('forms.loan.wizard.spending.paymentTagsHint') }}</p>
      </div>

      <div class="grid gap-1.5">
        <CategorySelectField
          :model-value="selectedDefaultCategory"
          :values="formattedCategories"
          label-key="name"
          :label="$t('forms.loan.wizard.spending.defaultCategoryLabel')"
          :placeholder="
            appDefaultCategory
              ? $t('forms.loan.wizard.spending.defaultCategoryPlaceholder', { name: appDefaultCategory.name })
              : $t('dialogs.manageTransaction.form.selectCategoryPlaceholder')
          "
          @update:model-value="(category) => (form.defaultCategoryId = category?.id ?? null)"
        />
        <p class="text-muted-foreground text-sm">{{ $t('forms.loan.wizard.spending.defaultCategoryHint') }}</p>
      </div>

      <UiButton
        v-if="!showExtraDetails"
        type="button"
        variant="ghost-primary"
        size="sm"
        class="justify-self-start"
        @click="showExtraDetails = true"
      >
        <PlusIcon class="size-4" />
        {{ $t('forms.loan.wizard.addExtraDetails') }}
      </UiButton>
      <div v-else class="grid grid-cols-1 items-end gap-x-4 gap-y-5 @sm/loan-form:grid-cols-2">
        <InputField
          v-model="form.lenderName"
          :label="$t('forms.loan.lenderNameLabel')"
          :placeholder="$t('forms.loan.lenderNamePlaceholder')"
          :error-message="getFieldErrorMessage('form.lenderName')"
          error-placement="absolute"
          @blur="touchField('form.lenderName')"
        />
        <InputField
          v-model="form.accountNumber"
          :label="$t('forms.loan.accountNumberLabel')"
          :placeholder="$t('forms.loan.accountNumberPlaceholder')"
          :error-message="getFieldErrorMessage('form.accountNumber')"
          error-placement="absolute"
          @blur="touchField('form.accountNumber')"
        />
      </div>
    </section>
  </form>
</template>
