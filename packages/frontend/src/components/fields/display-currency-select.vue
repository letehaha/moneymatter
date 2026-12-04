<script setup lang="ts">
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import type { ControlSize } from '@/components/lib/ui/control-size';
import { useCurrenciesStore } from '@/stores';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

// null (= "use base currency") maps to this value; it cannot collide with a real 3-letter currency code.
const BASE_CURRENCY_VALUE = 'base';

const props = defineProps<{
  modelValue: string | null;
  disabled?: boolean;
  size?: ControlSize;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string | null];
}>();

const { t } = useI18n();
const { baseCurrency, isoCurrenciesVerbose } = storeToRefs(useCurrenciesStore());

const leadingOptions = computed(() => [
  {
    value: BASE_CURRENCY_VALUE,
    label: t('forms.portfolioSettings.displayCurrencyBaseOption', { code: baseCurrency.value?.currencyCode ?? '' }),
  },
]);

const internalValue = computed(() => props.modelValue ?? BASE_CURRENCY_VALUE);

const onSelect = (value: string) => {
  emit('update:modelValue', value === BASE_CURRENCY_VALUE ? null : value);
};
</script>

<template>
  <div>
    <CurrencySelectField
      :model-value="internalValue"
      :currencies="isoCurrenciesVerbose.linked"
      :leading-options="leadingOptions"
      :label="$t('forms.portfolioSettings.displayCurrencyLabel')"
      :placeholder="$t('forms.portfolioSettings.displayCurrencyPlaceholder')"
      :disabled="disabled"
      :size="size"
      @update:model-value="onSelect"
    />
    <p class="text-muted-foreground mt-1 text-xs">
      {{ $t('forms.portfolioSettings.displayCurrencyDescription') }}
    </p>
  </div>
</template>
