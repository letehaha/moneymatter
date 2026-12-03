<script setup lang="ts">
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import { getCurrencyDecimals } from '@/js/helpers/currency-decimals';
import { computed } from 'vue';

export interface AssetPurchaseForm {
  purchasePrice: number | null;
  otherPurchaseCosts: number | null;
  purchaseDate: Date | undefined;
}

const props = defineProps<{ currencyCode: string; disabled?: boolean }>();
const form = defineModel<AssetPurchaseForm>({ required: true });

const decimals = computed(() => getCurrencyDecimals({ code: props.currencyCode }));
const dateOptions = { maxDate: new Date() };
</script>

<template>
  <div class="grid gap-4">
    <InputField
      v-model="form.purchasePrice"
      type="number"
      only-positive
      :decimals="decimals"
      :disabled="disabled"
      :label="$t('forms.assetPurchase.priceLabel')"
      :placeholder="$t('forms.assetPurchase.pricePlaceholder')"
    />

    <DateField
      v-model="form.purchaseDate"
      mode="date"
      clearable
      :disabled="disabled"
      :calendar-options="dateOptions"
      :label="$t('forms.assetPurchase.dateLabel')"
      @clear="form.purchaseDate = undefined"
    />

    <div>
      <InputField
        v-model="form.otherPurchaseCosts"
        type="number"
        only-positive
        :decimals="decimals"
        :disabled="disabled"
        :label="$t('forms.assetPurchase.otherCostsLabel')"
        :placeholder="$t('forms.assetPurchase.otherCostsPlaceholder')"
      />
      <p class="text-muted-foreground mt-1 text-xs">{{ $t('forms.assetPurchase.otherCostsHint') }}</p>
    </div>
  </div>
</template>
