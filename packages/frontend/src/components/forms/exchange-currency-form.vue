<script setup lang="ts">
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import TextareaField from '@/components/fields/textarea-field.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { useExchangeCurrency } from '@/composable/data-queries/portfolio-transfers';
import { usePortfolioCurrencySorting } from '@/composable/data-queries/use-portfolio-currency-sorting';
import { useFormValidation } from '@/composable/form-validator';
import { useCurrencyDecimalRule } from '@/composable/use-currency-decimal-rule';
import { getCurrencyDecimals, getSmallestCurrencyUnit } from '@/js/helpers/currency-decimals';
import { toLocalCurrencyNumber } from '@/js/helpers/formatters';
import type { PortfolioModel, UserCurrencyModel } from '@bt/shared/types';
import { format as formatDate } from 'date-fns';
import { minValue, required } from '@vuelidate/validators';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

interface Emit {
  (e: 'success'): void;
  (e: 'cancel'): void;
}

const props = defineProps<{
  portfolioId: string;
  portfolio: PortfolioModel;
  disabled?: boolean;
}>();

const emit = defineEmits<Emit>();

const { t } = useI18n();
const { addNotification } = useNotificationCenter();
const { balancesByCurrency, currencyOptions, findCurrency, formatBalance } = usePortfolioCurrencySorting(
  () => props.portfolioId,
);

const exchangeMutation = useExchangeCurrency();

const form = reactive<{
  fromCurrency: UserCurrencyModel | null;
  toCurrency: UserCurrencyModel | null;
  fromAmount: string;
  toAmount: string;
  date: Date;
  description: string;
}>({
  fromCurrency: null,
  toCurrency: null,
  fromAmount: '',
  toAmount: '',
  date: new Date(),
  description: '',
});

// Exclude the other field's selection so the same currency can't be picked in both
const fromCurrencyOptions = computed(() =>
  currencyOptions.value.filter((c) => c.code !== form.toCurrency?.currencyCode),
);
const toCurrencyOptions = computed(() =>
  currencyOptions.value.filter((c) => c.code !== form.fromCurrency?.currencyCode),
);

const fromCurrencyCode = computed({
  get: () => form.fromCurrency?.currencyCode ?? null,
  set: (code) => {
    form.fromCurrency = findCurrency({ code });
  },
});
const toCurrencyCode = computed({
  get: () => form.toCurrency?.currencyCode ?? null,
  set: (code) => {
    form.toCurrency = findCurrency({ code });
  },
});

// Get available cash for the selected "from" currency
const fromAvailableCash = computed(() => {
  if (!form.fromCurrency) return null;
  return balancesByCurrency.value.get(form.fromCurrency.currencyCode) ?? null;
});

const handleMaxAmount = () => {
  if (fromAvailableCash.value !== null && fromAvailableCash.value > 0) {
    form.fromAmount = String(fromAvailableCash.value);
  }
};

const fromDecimals = computed(() =>
  form.fromCurrency ? getCurrencyDecimals({ code: form.fromCurrency.currencyCode }) : undefined,
);
const toDecimals = computed(() =>
  form.toCurrency ? getCurrencyDecimals({ code: form.toCurrency.currencyCode }) : undefined,
);
const fromCurrencyDecimal = useCurrencyDecimalRule({ decimals: fromDecimals });
const toCurrencyDecimal = useCurrencyDecimalRule({ decimals: toDecimals });

// Validation
const validationRules = computed(() => ({
  fromCurrency: { required },
  toCurrency: { required },
  fromAmount: {
    required,
    minValue: minValue(getSmallestCurrencyUnit({ code: form.fromCurrency?.currencyCode })),
    fromCurrencyDecimal: fromCurrencyDecimal.rule.value,
  },
  toAmount: {
    required,
    minValue: minValue(getSmallestCurrencyUnit({ code: form.toCurrency?.currencyCode })),
    toCurrencyDecimal: toCurrencyDecimal.rule.value,
  },
  date: { required },
}));

const { isFormValid, getFieldErrorMessage, touchField, resetValidation } = useFormValidation(
  { form },
  computed(() => ({ form: validationRules.value })),
  {},
  {
    customValidationMessages: {
      required: t('forms.exchangeCurrency.validation.required'),
      minValue: t('forms.exchangeCurrency.validation.minValue'),
      fromCurrencyDecimal: fromCurrencyDecimal.message,
      toCurrencyDecimal: toCurrencyDecimal.message,
    },
  },
);

// Custom validation: currencies must differ
const sameCurrencyError = ref('');

const resetForm = () => {
  form.fromCurrency = null;
  form.toCurrency = null;
  form.fromAmount = '';
  form.toAmount = '';
  form.date = new Date();
  form.description = '';
  sameCurrencyError.value = '';
  resetValidation();
};

watch(
  () => [form.fromCurrency, form.toCurrency],
  () => {
    sameCurrencyError.value = '';
  },
);

const onSubmit = async () => {
  touchField('form.fromCurrency');
  touchField('form.toCurrency');
  touchField('form.fromAmount');
  touchField('form.toAmount');
  touchField('form.date');

  if (!isFormValid('form')) return;

  if (form.fromCurrency!.currencyCode === form.toCurrency!.currencyCode) {
    sameCurrencyError.value = t('forms.exchangeCurrency.validation.sameCurrency');
    return;
  }

  try {
    await exchangeMutation.mutateAsync({
      portfolioId: props.portfolioId,
      fromCurrencyCode: form.fromCurrency!.currencyCode,
      toCurrencyCode: form.toCurrency!.currencyCode,
      fromAmount: String(form.fromAmount),
      toAmount: String(form.toAmount),
      date: formatDate(form.date, 'yyyy-MM-dd'),
      description: form.description || undefined,
    });

    addNotification({
      text: t('forms.exchangeCurrency.notifications.success'),
      type: NotificationType.success,
    });

    resetForm();
    emit('success');
  } catch (error) {
    addNotification({
      text: error instanceof Error ? error.message : t('forms.exchangeCurrency.notifications.error'),
      type: NotificationType.error,
    });
  }
};
</script>

<template>
  <form class="grid w-full max-w-150 gap-6" @submit.prevent="onSubmit">
    <!-- From currency + amount -->
    <CurrencySelectField
      v-model="fromCurrencyCode"
      :label="$t('forms.exchangeCurrency.fromCurrencyLabel')"
      :currencies="fromCurrencyOptions"
      :placeholder="$t('forms.exchangeCurrency.currencyPlaceholder')"
      :disabled="exchangeMutation.isPending.value || disabled"
      :error-message="getFieldErrorMessage('form.fromCurrency') || sameCurrencyError"
    >
      <template #item-trailing="{ code }">
        <span v-if="formatBalance({ code })" class="text-muted-foreground text-sm tabular-nums">
          {{ formatBalance({ code }) }}
        </span>
      </template>
    </CurrencySelectField>

    <div>
      <InputField
        v-model="form.fromAmount"
        :label="$t('forms.exchangeCurrency.fromAmountLabel')"
        type="number"
        only-positive
        :decimals="fromDecimals"
        :placeholder="$t('forms.exchangeCurrency.amountPlaceholder')"
        :disabled="exchangeMutation.isPending.value || disabled"
        :error-message="getFieldErrorMessage('form.fromAmount')"
        @blur="touchField('form.fromAmount')"
      />

      <UiButton
        v-if="fromAvailableCash !== null && fromAvailableCash > 0"
        type="button"
        variant="link"
        size="sm"
        class="mt-1 h-auto p-0"
        @click="handleMaxAmount"
      >
        {{
          $t('forms.exchangeCurrency.maxButton', {
            amount: toLocalCurrencyNumber(fromAvailableCash, { currency: form.fromCurrency?.currencyCode }),
          })
        }}
      </UiButton>
    </div>

    <!-- To currency + amount -->
    <CurrencySelectField
      v-model="toCurrencyCode"
      :label="$t('forms.exchangeCurrency.toCurrencyLabel')"
      :currencies="toCurrencyOptions"
      :placeholder="$t('forms.exchangeCurrency.currencyPlaceholder')"
      :disabled="exchangeMutation.isPending.value || disabled"
      :error-message="getFieldErrorMessage('form.toCurrency') || sameCurrencyError"
    >
      <template #item-trailing="{ code }">
        <span v-if="formatBalance({ code })" class="text-muted-foreground text-sm tabular-nums">
          {{ formatBalance({ code }) }}
        </span>
      </template>
    </CurrencySelectField>

    <InputField
      v-model="form.toAmount"
      :label="$t('forms.exchangeCurrency.toAmountLabel')"
      type="number"
      only-positive
      :decimals="toDecimals"
      :placeholder="$t('forms.exchangeCurrency.amountPlaceholder')"
      :disabled="exchangeMutation.isPending.value || disabled"
      :error-message="getFieldErrorMessage('form.toAmount')"
      @blur="touchField('form.toAmount')"
    />

    <!-- Date -->
    <DateField
      v-model="form.date"
      :label="$t('forms.exchangeCurrency.dateLabel')"
      :disabled="exchangeMutation.isPending.value || disabled"
      :error-message="getFieldErrorMessage('form.date')"
      @blur="touchField('form.date')"
    />

    <!-- Description -->
    <TextareaField
      v-model="form.description"
      :label="$t('forms.exchangeCurrency.descriptionLabel')"
      :placeholder="$t('forms.exchangeCurrency.descriptionPlaceholder')"
      :disabled="exchangeMutation.isPending.value || disabled"
    />

    <!-- Submit / Cancel buttons -->
    <div class="flex justify-end gap-4">
      <UiButton
        type="button"
        variant="secondary"
        :disabled="exchangeMutation.isPending.value || disabled"
        @click="emit('cancel')"
      >
        {{ $t('forms.exchangeCurrency.cancelButton') }}
      </UiButton>
      <UiButton type="submit" class="min-w-30" :disabled="exchangeMutation.isPending.value || disabled">
        {{
          exchangeMutation.isPending.value
            ? $t('forms.exchangeCurrency.submitButtonLoading')
            : $t('forms.exchangeCurrency.submitButton')
        }}
      </UiButton>
    </div>
  </form>
</template>
