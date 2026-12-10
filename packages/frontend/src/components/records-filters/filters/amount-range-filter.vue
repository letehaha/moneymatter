<template>
  <div class="grid gap-2">
    <div :class="['flex', !joined && 'gap-2']">
      <InputField
        :model-value="amountGte"
        type="number"
        only-positive
        :label="compact ? undefined : $t('transactions.filters.amountRange.from')"
        :placeholder="
          compact
            ? $t('transactions.filters.amountRange.compactFrom')
            : $t('transactions.filters.amountRange.placeholderFrom')
        "
        :size="size"
        :class="joined ? 'flex-1 rounded-r-none border-r-0' : 'flex-1'"
        @update:model-value="$emit('update:amount-gte', $event)"
      />
      <InputField
        :model-value="amountLte"
        type="number"
        only-positive
        :label="compact ? undefined : $t('transactions.filters.amountRange.to')"
        :placeholder="
          compact
            ? $t('transactions.filters.amountRange.compactTo')
            : $t('transactions.filters.amountRange.placeholderTo')
        "
        :size="size"
        :class="joined ? 'flex-1 rounded-none border-r-0' : 'flex-1'"
        @update:model-value="$emit('update:amount-lte', $event)"
      />
      <!-- Fused into the compact chip: the checkbox segment is the trailing field,
           and the host's remove button attaches to its right edge. -->
      <label
        v-if="joined"
        class="border-input bg-input-background flex items-center gap-1.5 border px-2 text-sm whitespace-nowrap"
      >
        <Checkbox :model-value="inBaseCurrency" @update:model-value="setAmountCurrency" />
        {{ baseCurrencyCode }}
      </label>
    </div>

    <label v-if="!joined" class="flex items-center gap-2 text-sm">
      <Checkbox :model-value="inBaseCurrency" @update:model-value="setAmountCurrency" />
      {{ $t('transactions.filters.amountRange.baseCurrency', { currency: baseCurrencyCode }) }}
    </label>
  </div>
</template>

<script lang="ts" setup>
import { Checkbox } from '@/components/lib/ui/checkbox';
import { type ControlSize } from '@/components/lib/ui/control-size';
import InputField from '@/components/fields/input-field.vue';
import { useCurrenciesStore } from '@/stores/currencies';
import { AMOUNT_FILTER_CURRENCY } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { type PropType, computed } from 'vue';

const props = defineProps({
  amountGte: {
    type: Number,
    default: null,
  },
  amountLte: {
    type: Number,
    default: null,
  },
  /** Which amount the bounds compare: the account currency or the base currency. */
  amountCurrency: {
    type: String as PropType<AMOUNT_FILTER_CURRENCY>,
    default: AMOUNT_FILTER_CURRENCY.original,
  },
  /** Label-less variant for the inline filters toolbar; placeholders carry the meaning instead. */
  compact: {
    type: Boolean,
    default: false,
  },
  /**
   * Fuse min/max into what reads as a single field: no gap, squared inner
   * corners, and the max input's left border doubles as the divider line.
   * The right edge is left open (no border/rounding) for the host to attach
   * a trailing segment — the filter bar's remove button.
   */
  joined: {
    type: Boolean,
    default: false,
  },
  size: {
    type: String as PropType<ControlSize>,
  },
});

const emit = defineEmits(['update:amount-gte', 'update:amount-lte', 'update:amount-currency']);

const { baseCurrency } = storeToRefs(useCurrenciesStore());
const baseCurrencyCode = computed(() => baseCurrency.value?.currency?.code ?? '');
const inBaseCurrency = computed(() => props.amountCurrency === AMOUNT_FILTER_CURRENCY.base);

const setAmountCurrency = (checked: boolean | 'indeterminate') =>
  emit('update:amount-currency', checked === true ? AMOUNT_FILTER_CURRENCY.base : AMOUNT_FILTER_CURRENCY.original);
</script>
