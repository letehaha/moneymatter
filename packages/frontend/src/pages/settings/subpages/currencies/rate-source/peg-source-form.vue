<template>
  <div class="grid gap-3 @[26rem]/currencies:grid-cols-2" data-testid="rate-source-peg-form">
    <CurrencySelectField
      :model-value="model.pegCurrency"
      :currencies="pegCurrencies"
      :label="$t('settings.currencies.dialog.sourceView.pegCurrency')"
      :placeholder="$t('settings.currencies.rateSource.peg.currencyPlaceholder')"
      :disabled="disabled"
      :error-message="errors.pegCurrency ? $t(errors.pegCurrency) : undefined"
      data-testid="rate-source-peg-currency"
      @update:model-value="model = { ...model, pegCurrency: $event }"
    />

    <InputField
      :model-value="model.factor"
      :label="$t('settings.currencies.dialog.sourceView.pegAmount', { code })"
      :placeholder="$t('settings.currencies.rateSource.peg.factorPlaceholder')"
      :disabled="disabled"
      :error-message="errors.factor ? $t(errors.factor) : undefined"
      trailing-icon-css-class="px-2"
      data-testid="rate-source-peg-factor"
      @update:model-value="model = { ...model, factor: String($event ?? '') }"
    >
      <template v-if="model.pegCurrency" #iconTrailing>
        <CurrencyChip :code="model.pegCurrency" data-testid="rate-source-peg-target" />
      </template>
    </InputField>
  </div>
</template>

<script setup lang="ts">
import CurrencyChip from '@/components/common/currency-chip.vue';
import InputField from '@/components/fields/input-field.vue';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';

import type { RateSourceDraft, RateSourceDraftErrors } from './rate-source-draft';
import { useCurrencyOptions } from './use-currency-options';

defineProps<{
  /** The custom currency being priced. */
  code: string;
  errors: RateSourceDraftErrors;
  disabled?: boolean;
}>();

const model = defineModel<RateSourceDraft['peg']>({ required: true });

const { pegCurrencies } = useCurrencyOptions();
</script>
