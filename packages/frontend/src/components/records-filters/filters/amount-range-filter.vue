<template>
  <FieldLabel :label="compact ? undefined : $t('transactions.filters.amountRange.label')" only-template>
    <div class="flex">
      <InputField
        :model-value="amountGte"
        type="number"
        only-positive
        :placeholder="$t('transactions.filters.amountRange.compactFrom')"
        class="flex-1 rounded-r-none border-r-0"
        @update:model-value="$emit('update:amount-gte', $event)"
      />
      <InputField
        :model-value="amountLte"
        type="number"
        only-positive
        :placeholder="$t('transactions.filters.amountRange.compactTo')"
        class="flex-1 rounded-none border-r-0"
        @update:model-value="$emit('update:amount-lte', $event)"
      />
      <DesktopOnlyTooltip>
        <Button
          type="button"
          variant="field"
          :aria-label="$t('transactions.filters.amountRange.baseCurrencyTitle')"
          :aria-pressed="inBaseCurrency"
          :class="
            cn(
              'shrink-0 px-3',
              compact ? 'rounded-none pr-5.5' : 'rounded-l-none',
              inBaseCurrency ? 'bg-accent text-primary-text hover:bg-accent' : 'text-muted-foreground',
            )
          "
          @click="toggleAmountCurrency"
        >
          <CoinsIcon class="size-4" />
        </Button>
        <template #content>
          <div class="max-w-64">
            <p class="font-semibold">{{ $t('transactions.filters.amountRange.baseCurrencyTitle') }}</p>
            <p>{{ $t('transactions.filters.amountRange.baseCurrencyHint') }}</p>
          </div>
        </template>
      </DesktopOnlyTooltip>
    </div>
  </FieldLabel>
</template>

<script lang="ts" setup>
import FieldLabel from '@/components/fields/components/field-label.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { cn } from '@/lib/utils';
import { CoinsIcon } from '@lucide/vue';
import { AMOUNT_FILTER_CURRENCY } from '@bt/shared/types';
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
  amountCurrency: {
    type: String as PropType<AMOUNT_FILTER_CURRENCY>,
    default: AMOUNT_FILTER_CURRENCY.original,
  },
  /**
   * Toolbar chip variant: no label, and the right edge is left open for the
   * host's remove button, which overlaps it by the corner radius.
   */
  compact: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(['update:amount-gte', 'update:amount-lte', 'update:amount-currency']);

const inBaseCurrency = computed(() => props.amountCurrency === AMOUNT_FILTER_CURRENCY.base);

const toggleAmountCurrency = () =>
  emit('update:amount-currency', inBaseCurrency.value ? AMOUNT_FILTER_CURRENCY.original : AMOUNT_FILTER_CURRENCY.base);
</script>
