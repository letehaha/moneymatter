<script setup lang="ts">
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import { useCurrenciesStore } from '@/stores';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';

defineProps<{
  modelValue: string | null;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string | null];
}>();

const { t } = useI18n();
const { systemCurrencies } = storeToRefs(useCurrenciesStore());
</script>

<template>
  <CurrencySelectField
    :model-value="modelValue"
    :currencies="systemCurrencies"
    group-linked
    :disabled="disabled"
    :placeholder="t('pages.integrations.common.currencyPicker.placeholder')"
    @update:model-value="(code) => emit('update:modelValue', code)"
  />
</template>
