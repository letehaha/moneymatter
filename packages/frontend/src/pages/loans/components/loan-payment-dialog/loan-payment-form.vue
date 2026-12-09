<script setup lang="ts">
import { VERBOSE_PAYMENT_TYPES } from '@/common/const';
import {
  getMaxLoanPayment,
  hasUnequalLoanLegs,
  isLoanOverpayment,
  isLoanPaymentPreAnchor,
} from '@/common/utils/loan-payment';
import HintIcon from '@/components/common/hint-icon.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import AccountSelectField from '@/components/fields/account-select-field.vue';
import FormRow from '@/components/dialogs/manage-transaction/components/form-row.vue';
import { useDeleteTransaction, useSubmitTransaction } from '@/components/dialogs/manage-transaction/composables';
import { useDefaultPaymentType } from '@/components/dialogs/manage-transaction/composables/use-default-payment-type';
import { resolveAccountPaymentType } from '@/components/dialogs/manage-transaction/utils/resolve-account-payment-type';
import { useLoans, useUnlinkLoanPayment } from '@/composable/data-queries/loans';
import { useDateLocale } from '@/composable/use-date-locale';
import { useNotificationCenter } from '@/components/notification-center';
import { ApiErrorResponseError } from '@/js/errors';
import { FORM_TYPES, type UI_FORM_STRUCT } from '@/components/dialogs/manage-transaction/types';
import type { FormattedCategory } from '@/common/types';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { Checkbox } from '@/components/lib/ui/checkbox';
import SourceAccountInfoPopover from './source-account-info-popover.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useAccountDropdownPrefs } from '@/composable/use-account-dropdown-prefs';
import { useFormValidation } from '@/composable/form-validator';
import { useCurrencyDecimalRule } from '@/composable/use-currency-decimal-rule';
import { useExchangeRates } from '@/composable/data-queries/currencies';
import { useFormatCurrency } from '@/composable/formatters';
import { getCurrencyDecimals, getSmallestCurrencyUnit, roundToDecimals } from '@/js/helpers/currency-decimals';
import { outstandingAmount } from '@/pages/loans/utils/outstanding-amount';
import { estimateLoanInterest, estimateLoanPrincipal } from '@/pages/loans/utils/principal-estimate';
import { useAccountsStore, useCategoriesStore } from '@/stores';
import { AccountModel, type TransactionModel } from '@bt/shared/types';
import { helpers, minValue, required } from '@vuelidate/validators';
import { HandCoinsIcon, InfoIcon, Trash2Icon, UnlinkIcon } from '@lucide/vue';
import { parseISO } from 'date-fns';
import { DialogClose, DialogTitle } from 'reka-ui';
import { storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  /** Destination loan account. Required for both create and edit modes. */
  loanAccount: AccountModel;
  /** Source-side leg in edit mode (the expense transaction on the user's bank account). */
  transaction?: TransactionModel;
  /** Loan-side leg in edit mode (the income transaction on the loan account). */
  oppositeTransaction?: TransactionModel;
}>();

const emit = defineEmits<{ 'close-modal': [] }>();

const { t } = useI18n();
const { txTargetableSourceAccountsActiveFirst, accountsRecord } = storeToRefs(useAccountsStore());
// `useSubmitTransaction`'s prepopulateForm-style fallbacks need a real FormattedCategory even though
// loan payments are transfers (categoryId stays null on the wire).
const { formattedCategories } = storeToRefs(useCategoriesStore());

const isEdit = computed(() => Boolean(props.transaction));

const { resolveDefaultAccount } = useAccountDropdownPrefs();

const initialSourceAccount = computed<AccountModel | null>(() => {
  if (props.transaction) return accountsRecord.value[props.transaction.accountId] ?? null;
  return resolveDefaultAccount({ accounts: txTargetableSourceAccountsActiveFirst.value });
});

const form = ref<{
  account: AccountModel | null;
  amount: number | null;
  targetAmount: number | null;
  principal: number | null;
  /** Null when the payment isn't split into interest. */
  interest: number | null;
  /** Null until the user picks: a new payment then follows the loan's own setting. */
  countPrincipalAsSpending: boolean | null;
  time: Date;
}>({
  account: initialSourceAccount.value,
  amount: props.transaction?.amount ?? null,
  targetAmount: props.oppositeTransaction?.amount ?? null,
  principal: props.oppositeTransaction?.amount ?? null,
  interest: props.oppositeTransaction?.interestAmount ?? null,
  countPrincipalAsSpending: props.transaction?.countPrincipalAsSpending ?? null,
  time: props.transaction ? new Date(props.transaction.time) : new Date(),
});

const sourceCurrency = computed(() => form.value.account?.currencyCode);
const loanCurrency = computed(() => props.loanAccount.currencyCode);
const sourceMeta = computed(() => form.value.account?.currencyMeta);
const sourceDecimals = computed(() => getCurrencyDecimals({ code: sourceCurrency.value, meta: sourceMeta.value }));
const loanDecimals = computed(() =>
  getCurrencyDecimals({ code: loanCurrency.value, meta: props.loanAccount.currencyMeta }),
);
const sourceDecimal = useCurrencyDecimalRule({ decimals: sourceDecimals });

const isCurrenciesDifferent = computed(
  () => !!form.value.account && form.value.account.currencyCode !== props.loanAccount.currencyCode,
);

const { convert: convertCurrency, data: exchangeRates } = useExchangeRates();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { format: formatDate } = useDateLocale();

// Largest payment that keeps the loan at or above zero. In edit mode the
// existing leg is credited back so re-saving the same value isn't an overpay.
const maxLoanPaymentAllowed = computed(() =>
  getMaxLoanPayment({
    loanCurrentBalance: props.loanAccount.currentBalance,
    existingLegAmount: props.oppositeTransaction?.amount ?? 0,
  }),
);

// Reuses the Loans page's TanStack Query cache to reach the loan's balance anchor date.
const { data: loansData, isPending: isLoansPending } = useLoans();

const loanDetails = computed(() => loansData.value?.find((l) => l.id === props.loanAccount.id)?.loanDetails);
const loanAnchorDate = computed(() => loanDetails.value?.balanceAnchorDate);

// Untouched, the principal follows the amount: the estimate on create, the amount itself on edit.
// An edit of unequal same-currency legs starts touched so the stored principal stays.
const isPrincipalTouched = ref(hasUnequalLoanLegs({ legA: props.transaction, legB: props.oppositeTransaction }));
const autoPrincipal = computed(() => {
  const amount = Number(form.value.amount);
  if (form.value.amount == null || !(amount > 0)) return null;
  if (isEdit.value || !loanDetails.value) return amount;
  return (
    estimateLoanPrincipal({
      outstanding: outstandingAmount({ balance: props.loanAccount.currentBalance }),
      amount,
      plannedPayment: loanDetails.value.plannedPayment,
      interestRate: loanDetails.value.interestRate,
      decimals: loanDecimals.value,
    }) ?? amount
  );
});
watch(autoPrincipal, (value) => {
  if (!isPrincipalTouched.value) form.value.principal = value;
});
watch(isCurrenciesDifferent, () => {
  isPrincipalTouched.value = false;
  form.value.principal = autoPrincipal.value;
});
const onPrincipalInput = () => {
  isPrincipalTouched.value = true;
};

// A cleared input holds '' at runtime.
const toNumberOrNull = ({ value }: { value: unknown }) => (value == null || value === '' ? null : Number(value));

// A new payment's interest follows the estimate until the user edits it; an edit keeps the stored value.
const isInterestTouched = ref(isEdit.value);
const autoInterest = computed(() => {
  const amount = toNumberOrNull({ value: form.value.amount });
  const principal = toNumberOrNull({ value: form.value.principal });
  if (isEdit.value || !loanDetails.value || amount == null || principal == null) return null;
  return estimateLoanInterest({
    outstanding: outstandingAmount({ balance: props.loanAccount.currentBalance }),
    amount,
    principal,
    interestRate: loanDetails.value.interestRate,
    decimals: loanDecimals.value,
  });
});
watch(
  autoInterest,
  (value) => {
    if (!isInterestTouched.value) form.value.interest = value;
  },
  { immediate: true },
);
const isInterestEstimate = computed(() => !isInterestTouched.value && form.value.interest != null);
const onInterestInput = () => {
  isInterestTouched.value = true;
};

const countPrincipalAsSpending = computed({
  get: () => form.value.countPrincipalAsSpending ?? loanDetails.value?.countPrincipalAsSpending ?? true,
  set: (value: boolean) => {
    form.value.countPrincipalAsSpending = value;
  },
});

const breakdown = computed(() => {
  const amount = toNumberOrNull({ value: form.value.amount });
  if (isCurrenciesDifferent.value || amount == null || !(amount > 0)) return null;
  const principal = toNumberOrNull({ value: form.value.principal }) ?? 0;
  const interest = toNumberOrNull({ value: form.value.interest }) ?? 0;
  return {
    principal,
    interest,
    other: roundToDecimals({ value: amount - principal - interest, decimals: loanDecimals.value }),
  };
});

// A payment dated before the anchor is already baked into the opening snapshot and
// exempt from the overpay guard on the backend, so the client-side rule skips it too.
const isPreAnchorPayment = computed(() =>
  isLoanPaymentPreAnchor({ paymentDate: form.value.time, balanceAnchorDate: loanAnchorDate.value }),
);

const anchorDateDisplay = computed(() =>
  loanAnchorDate.value ? formatDate(parseISO(loanAnchorDate.value), 'MMM d, yyyy') : '',
);

// Soft heads-up only: flags a positive-balance account being driven negative. Accounts already in the
// red (credit lines) overdraw by design, so they're excluded; the app allows negative balances anyway.
const wouldOverdrawSource = computed(() => {
  const account = form.value.account;
  if (!account) return false;
  const amount = Number(form.value.amount);
  if (!Number.isFinite(amount) || amount <= 0) return false;
  return account.currentBalance >= 0 && amount > account.currentBalance;
});

const { addSuccessNotification, addErrorNotification } = useNotificationCenter();

const submitMutation = useSubmitTransaction({ onSuccess: () => emit('close-modal') });
const deleteMutation = useDeleteTransaction({ onSuccess: () => emit('close-modal') });
const unlinkMutation = useUnlinkLoanPayment();

const isLoading = computed(
  () =>
    submitMutation.isPending.value ||
    deleteMutation.isPending.value ||
    unlinkMutation.isPending.value ||
    isLoansPending.value,
);

// `submit` needs a fallback category from the store; keep the button disabled until it hydrates so a
// fast click after page load doesn't turn into a silent no-op.
const categoriesReady = computed(() => formattedCategories.value.length > 0);

const validationRules = computed(() => {
  // Matches the backend's row-locked overpay guard on the loan-side amount: the target amount
  // cross-currency, the principal same-currency.
  const overpayRule = helpers.withMessage(
    () =>
      t('dialogs.loanPayment.overpayError', {
        max: formatAmountByCurrencyCode({
          amount: maxLoanPaymentAllowed.value,
          currencyCode: props.loanAccount.currencyCode,
        }),
      }),
    (value: unknown) => {
      // Pre-anchor payments never enter the post-anchor balance sum, so the backend
      // exempts them from the overpay guard — mirror that and let any amount through.
      if (isPreAnchorPayment.value) return true;
      if (value == null || value === '') return true;
      return !isLoanOverpayment({
        amount: Number(value),
        maxPayment: maxLoanPaymentAllowed.value,
        decimals: loanDecimals.value,
      });
    },
  );

  return {
    form: {
      account: { required },
      amount: {
        required,
        minValue: minValue(getSmallestCurrencyUnit({ code: sourceCurrency.value, meta: sourceMeta.value })),
        currencyDecimal: sourceDecimal.rule.value,
      },
      principal: isCurrenciesDifferent.value
        ? {}
        : {
            required,
            minValue: minValue(getSmallestCurrencyUnit({ code: sourceCurrency.value, meta: sourceMeta.value })),
            notAboveAmount: helpers.withMessage(
              () => t('dialogs.loanPayment.principalAboveAmountError'),
              (value: unknown) =>
                value == null ||
                value === '' ||
                form.value.amount == null ||
                Number(value) <= Number(form.value.amount),
            ),
            notOverpay: overpayRule,
            currencyDecimal: sourceDecimal.rule.value,
          },
      interest: isCurrenciesDifferent.value
        ? {}
        : {
            notAboveRemainder: helpers.withMessage(
              () => t('dialogs.loanPayment.interestAboveRemainderError'),
              () => !breakdown.value?.interest || breakdown.value.other >= 0,
            ),
            currencyDecimal: sourceDecimal.rule.value,
          },
      targetAmount: isCurrenciesDifferent.value
        ? {
            required,
            minValue: minValue(
              getSmallestCurrencyUnit({ code: loanCurrency.value, meta: props.loanAccount.currencyMeta }),
            ),
            notOverpay: overpayRule,
          }
        : {},
    },
  };
});

const { isFormValid, getFieldErrorMessage, touchField } = useFormValidation(
  { form },
  validationRules,
  {},
  {
    customValidationMessages: {
      required: t('dialogs.manageTransaction.form.validation.required'),
      minValue: t('dialogs.manageTransaction.form.validation.minValue'),
      currencyDecimal: sourceDecimal.message,
    },
  },
);

const accountErrorMessage = computed(() => getFieldErrorMessage('form.account'));
const amountErrorMessage = computed(() => getFieldErrorMessage('form.amount'));
const targetAmountErrorMessage = computed(() => getFieldErrorMessage('form.targetAmount'));
const principalErrorMessage = computed(() => getFieldErrorMessage('form.principal'));
const interestErrorMessage = computed(() => getFieldErrorMessage('form.interest'));

// Re-fires on every Amount blur; a hand-edited loan-side value survives until Amount changes again.
const prefillTargetAmount = () => {
  if (!isCurrenciesDifferent.value) return;
  if (form.value.amount == null) return;
  const sourceCode = form.value.account?.currencyCode;
  if (!sourceCode) return;
  const converted = convertCurrency({
    amount: Number(form.value.amount),
    from: sourceCode,
    to: props.loanAccount.currencyCode,
  });
  if (converted == null) return;
  form.value.targetAmount = converted;
};

const onAmountBlur = () => {
  touchField('form.amount');
  prefillTargetAmount();
};

// Rates start as empty placeholder data, so a user who fills Amount first gets no prefill. Re-run once
// rates land, but only while the loan-side field is still empty so a hand-entered value survives.
watch(exchangeRates, () => {
  if (form.value.targetAmount != null) return;
  prefillTargetAmount();
});

// Update params always forward `paymentType`, so in edit mode it must reflect the stored value — a
// fixed default would silently rewrite it. The user's default applies to new payments only.
const { defaultPaymentType } = useDefaultPaymentType();
const paymentType = computed(() =>
  props.transaction
    ? (VERBOSE_PAYMENT_TYPES.find((item) => item.value === props.transaction?.paymentType) ?? null)
    : resolveAccountPaymentType({ account: form.value.account, fallback: defaultPaymentType.value }),
);

const buildFormStruct = ({ fallbackCategory }: { fallbackCategory: FormattedCategory }): UI_FORM_STRUCT => ({
  type: FORM_TYPES.transfer,
  amount: Number(form.value.amount),
  account: form.value.account!,
  toAccount: props.loanAccount,
  toPortfolio: null,
  targetAmount: isCurrenciesDifferent.value ? Number(form.value.targetAmount) : Number(form.value.amount),
  loanPrincipal: isCurrenciesDifferent.value ? undefined : Number(form.value.principal),
  countPrincipalAsSpending: isCurrenciesDifferent.value ? undefined : countPrincipalAsSpending.value,
  loanInterest: isCurrenciesDifferent.value ? undefined : toNumberOrNull({ value: form.value.interest }),
  category: fallbackCategory,
  time: form.value.time,
  paymentType: paymentType.value,
  note: undefined,
  refundedByTxs: undefined,
  refundsTx: undefined,
  // Seeded from the source leg so an edit with no tag/payee UI in this dialog
  // diffs to "unchanged" against `prepareTxUpdationParams` instead of wiping
  // whatever the transaction already carries. `props.transaction` is absent
  // in creation mode, so both fall back to empty naturally.
  tagIds: props.transaction?.tags?.map((tag) => tag.id) ?? [],
  payeeId: props.transaction?.payeeId ?? null,
  categoryUserTouched: false,
});

const submit = () => {
  touchField('form.account');
  touchField('form.amount');
  touchField('form.targetAmount');
  touchField('form.principal');
  touchField('form.interest');
  if (!isFormValid('form')) return;

  // Transfers persist with `categoryId: null` — `fallbackCategory` only satisfies UI_FORM_STRUCT's
  // non-nullable type; this guard keeps an unhydrated categories store from smuggling `undefined` through it.
  const fallbackCategory = formattedCategories.value[0];
  if (!fallbackCategory) return;

  submitMutation.mutate({
    form: buildFormStruct({ fallbackCategory }),
    isFormCreation: !isEdit.value,
    isTransferTx: true,
    isCurrenciesDifferent: isCurrenciesDifferent.value,
    isOriginalRefundsOverriden: false,
    isRecordBankLocked: false,
    isRecordOnBankAccount: false,
    transaction: props.transaction,
    linkedTransaction: null,
  });
};

const isDeleteConfirmOpen = ref(false);
const isUnlinkConfirmOpen = ref(false);

const deletePayment = () => {
  if (!props.transaction) return;
  deleteMutation.mutate({ transactionId: props.transaction.id });
};

const unlinkPayment = () => {
  if (!props.transaction) return;
  unlinkMutation.mutate(
    { id: props.loanAccount.id, transactionId: props.transaction.id },
    {
      onSuccess: () => {
        addSuccessNotification(t('dialogs.loanPayment.unlinkSuccess'));
        emit('close-modal');
      },
      onError: (error) => {
        if (error instanceof ApiErrorResponseError) {
          addErrorNotification(error.data.message ?? error.message);
        } else {
          addErrorNotification(t('dialogs.loanPayment.unlinkError'));
        }
      },
    },
  );
};
</script>

<template>
  <div class="rounded-t-xl">
    <div class="bg-app-transfer-color h-3 rounded-t-lg" />
    <div class="mb-4 flex items-center justify-between px-6 py-3">
      <DialogTitle>
        <span class="text-2xl">
          {{ isEdit ? $t('dialogs.loanPayment.editTitle') : $t('dialogs.loanPayment.createTitle') }}
        </span>
      </DialogTitle>
      <DialogClose as-child>
        <Button variant="ghost">{{ $t('dialogs.manageTransaction.form.closeButton') }}</Button>
      </DialogClose>
    </div>

    <div class="space-y-1 px-6 pb-6">
      <div class="bg-muted/40 mb-4 flex items-center gap-2 rounded-lg px-3 py-2.5">
        <HandCoinsIcon class="text-app-transfer-color size-4 shrink-0" />
        <div class="min-w-0 flex-1">
          <div class="text-muted-foreground text-xs">{{ $t('dialogs.loanPayment.payingTo') }}</div>
          <div class="truncate text-sm font-medium">{{ loanAccount.name }}</div>
        </div>
        <div class="text-muted-foreground shrink-0 text-xs">{{ loanCurrency }}</div>
      </div>

      <FormRow>
        <AccountSelectField
          v-model="form.account"
          :label="$t('dialogs.loanPayment.fromAccountLabel')"
          :accounts="txTargetableSourceAccountsActiveFirst"
          :placeholder="$t('dialogs.loanPayment.fromAccountPlaceholder')"
          :disabled="isLoading"
          :error-message="accountErrorMessage"
        />
      </FormRow>

      <Callout variant="info" class="mb-2 text-xs">
        {{ $t('dialogs.loanPayment.syncedAccountHint') }} <SourceAccountInfoPopover />
      </Callout>

      <FormRow>
        <InputField
          v-model="form.amount"
          :label="$t('dialogs.loanPayment.amountLabel')"
          type="number"
          :decimals="sourceDecimals"
          only-positive
          :placeholder="$t('dialogs.loanPayment.amountPlaceholder')"
          :disabled="isLoading"
          :error-message="amountErrorMessage"
          @blur="onAmountBlur"
        >
          <template #iconTrailing>
            <span>{{ sourceCurrency }}</span>
          </template>
        </InputField>
      </FormRow>

      <p v-if="wouldOverdrawSource" class="text-warning-text -mt-1 px-1 text-xs">
        {{ $t('dialogs.loanPayment.overdrawWarning', { account: form.account?.name ?? '' }) }}
      </p>

      <FormRow v-if="isCurrenciesDifferent">
        <InputField
          v-model="form.targetAmount"
          :label="$t('dialogs.loanPayment.targetAmountLabel')"
          type="number"
          :decimals="loanDecimals"
          only-positive
          :placeholder="$t('dialogs.loanPayment.targetAmountPlaceholder')"
          :disabled="isLoading"
          :error-message="targetAmountErrorMessage"
          @blur="touchField('form.targetAmount')"
        >
          <template #label-after>
            <DesktopOnlyTooltip
              :content="
                $t('dialogs.loanPayment.targetAmountTooltip', {
                  source: sourceCurrency ?? '',
                  loan: loanCurrency ?? '',
                })
              "
              side="top"
            >
              <InfoIcon class="text-muted-foreground size-3.5 cursor-help" />
            </DesktopOnlyTooltip>
          </template>
          <template #iconTrailing>
            <span>{{ loanCurrency }}</span>
          </template>
        </InputField>
      </FormRow>

      <FormRow>
        <div class="flex flex-col gap-3 rounded-xl border p-3.5" :class="{ 'bg-muted/40': isCurrenciesDifferent }">
          <div class="text-sm font-semibold">{{ $t('dialogs.loanPayment.breakdown.title') }}</div>

          <p v-if="isCurrenciesDifferent" class="text-muted-foreground text-sm">
            {{
              $t('dialogs.loanPayment.breakdown.crossCurrency', {
                amount:
                  form.targetAmount != null
                    ? formatAmountByCurrencyCode({ amount: Number(form.targetAmount), currencyCode: loanCurrency })
                    : loanCurrency,
                currency: loanCurrency,
              })
            }}
          </p>

          <template v-else>
            <div v-if="breakdown" class="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
              <div v-if="breakdown.principal > 0" class="bg-loan-principal" :style="{ flex: breakdown.principal }" />
              <div v-if="breakdown.interest > 0" class="bg-loan-interest" :style="{ flex: breakdown.interest }" />
              <div v-if="breakdown.other > 0" class="bg-loan-charges" :style="{ flex: breakdown.other }" />
            </div>

            <div>
              <div class="mb-1.5 flex items-center gap-2 text-sm font-medium">
                <span class="bg-loan-principal size-2 rounded-full" aria-hidden="true" />
                {{ $t('dialogs.loanPayment.breakdown.principal') }}
                <HintIcon :content="$t('dialogs.loanPayment.principalHint')" />
              </div>
              <InputField
                v-model="form.principal"
                type="number"
                :decimals="loanDecimals"
                only-positive
                non-label-wrapper
                :aria-label="$t('dialogs.loanPayment.breakdown.principal')"
                :placeholder="$t('dialogs.loanPayment.principalPlaceholder')"
                :disabled="isLoading"
                :error-message="principalErrorMessage"
                @update:model-value="onPrincipalInput"
                @blur="touchField('form.principal')"
              >
                <template #iconTrailing>
                  <span>{{ loanCurrency }}</span>
                </template>
              </InputField>
            </div>

            <div>
              <div class="mb-1.5 flex items-center gap-2 text-sm font-medium">
                <span class="bg-loan-interest size-2 rounded-full" aria-hidden="true" />
                {{ $t('dialogs.loanPayment.breakdown.interest') }}
                <span
                  v-if="isInterestEstimate"
                  class="bg-warning/15 text-warning-text ml-auto rounded-full px-2 py-0.5 text-xs font-medium"
                >
                  {{ $t('dialogs.loanPayment.breakdown.estimate') }}
                </span>
              </div>
              <InputField
                v-model="form.interest"
                type="number"
                :decimals="loanDecimals"
                only-positive
                non-label-wrapper
                :aria-label="$t('dialogs.loanPayment.breakdown.interest')"
                :placeholder="$t('dialogs.loanPayment.breakdown.interestPlaceholder')"
                :disabled="isLoading"
                :error-message="interestErrorMessage"
                @update:model-value="onInterestInput"
                @blur="touchField('form.interest')"
              >
                <template #iconTrailing>
                  <span>{{ loanCurrency }}</span>
                </template>
              </InputField>
            </div>

            <div class="flex items-center gap-2 text-sm">
              <span class="bg-loan-charges size-2 rounded-full" aria-hidden="true" />
              <span class="font-medium">{{ $t('dialogs.loanPayment.breakdown.other') }}</span>
              <span class="ml-auto font-medium">
                {{
                  formatAmountByCurrencyCode({ amount: Math.max(0, breakdown?.other ?? 0), currencyCode: loanCurrency })
                }}
              </span>
              <span class="text-muted-foreground">{{ $t('dialogs.loanPayment.breakdown.otherHint') }}</span>
            </div>
          </template>
        </div>

        <div v-if="!isCurrenciesDifferent" class="mt-3 flex items-center gap-2">
          <label class="flex cursor-pointer items-center gap-3">
            <Checkbox v-model="countPrincipalAsSpending" :disabled="isLoading" />
            <span class="text-sm leading-none font-medium">
              {{ $t('dialogs.loanPayment.countPrincipalAsSpendingLabel') }}
            </span>
          </label>
          <HintIcon :content="$t('dialogs.loanPayment.countPrincipalAsSpendingHint')" />
        </div>
      </FormRow>

      <FormRow>
        <DateField
          v-model="form.time"
          :label="$t('dialogs.manageTransaction.form.datetimeLabel')"
          :disabled="isLoading"
          :calendar-options="{ maxDate: new Date() }"
        />
      </FormRow>

      <p v-if="isPreAnchorPayment" class="text-warning-text -mt-1 px-1 text-xs">
        {{ $t('dialogs.loanPayment.preAnchorWarning', { date: anchorDateDisplay }) }}
      </p>

      <div class="flex items-center justify-between pt-6">
        <div v-if="isEdit" class="flex gap-2">
          <Button variant="soft-destructive" :disabled="isLoading" @click="isDeleteConfirmOpen = true">
            <Trash2Icon class="size-4" />
            {{ $t('dialogs.manageTransaction.form.deleteButton') }}
          </Button>
          <Button variant="outline" :disabled="isLoading" @click="isUnlinkConfirmOpen = true">
            <UnlinkIcon class="size-4" />
            {{ $t('dialogs.loanPayment.unlinkButton') }}
          </Button>
        </div>
        <Button class="ml-auto min-w-30" :disabled="isLoading || !categoriesReady" @click="submit">
          {{
            isLoading
              ? $t('dialogs.manageTransaction.form.loadingButton')
              : isEdit
                ? $t('dialogs.loanPayment.saveButton')
                : $t('dialogs.loanPayment.recordButton')
          }}
        </Button>
      </div>
    </div>

    <ResponsiveAlertDialog
      v-model:open="isDeleteConfirmOpen"
      :confirm-label="$t('dialogs.manageTransaction.form.deleteButton')"
      confirm-variant="destructive"
      :confirm-disabled="isLoading"
      @confirm="deletePayment"
    >
      <template #title>{{ $t('dialogs.loanPayment.deleteConfirmTitle') }}</template>
      <template #description>{{ $t('dialogs.loanPayment.deleteConfirmDescription') }}</template>
    </ResponsiveAlertDialog>

    <ResponsiveAlertDialog
      v-model:open="isUnlinkConfirmOpen"
      :confirm-label="$t('dialogs.loanPayment.unlinkButton')"
      confirm-variant="destructive"
      :confirm-disabled="isLoading"
      @confirm="unlinkPayment"
    >
      <template #title>{{ $t('dialogs.loanPayment.unlinkConfirmTitle') }}</template>
      <template #description>{{ $t('dialogs.loanPayment.unlinkConfirmDescription') }}</template>
    </ResponsiveAlertDialog>
  </div>
</template>
