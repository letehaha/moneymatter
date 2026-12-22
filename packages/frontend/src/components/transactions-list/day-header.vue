<script lang="ts" setup>
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { getCurrentLocale } from '@/i18n';
import { getCurrencyDecimals } from '@/js/helpers/currency-decimals';
import { cn } from '@/lib/utils';
import { computed } from 'vue';

import { getDayHeaderLabel } from './day-headers';

const props = defineProps<{
  date: Date;
  /** Net of the day, in `currencyCode` or else the base currency; hidden when zero. */
  total?: number;
  currencyCode?: string;
}>();

const { locale } = useDateLocale();
const { formatBaseCurrency, formatAmountByCurrencyCode, baseCurrencyDecimals } = useFormatCurrency();

const label = computed(() =>
  getDayHeaderLabel({ date: props.date, now: new Date(), locale: locale.value, intlLocale: getCurrentLocale() }),
);
const totalDecimals = computed(() =>
  props.currencyCode ? getCurrencyDecimals({ code: props.currencyCode }) : baseCurrencyDecimals.value,
);
// Summed decimals leave float residue; a total that rounds to zero is hidden.
const shownTotal = computed(() =>
  props.total !== undefined && Math.abs(props.total) >= 0.5 * 10 ** -totalDecimals.value ? props.total : null,
);
</script>

<template>
  <div
    class="bg-card/95 [container-type:scroll-state] sticky z-5 flex h-10 items-center gap-3 px-2 text-sm backdrop-blur"
    data-testid="transactions-day-header"
  >
    <span class="shrink-0 font-semibold">
      {{ label.primary }}
      <span v-if="label.secondary" class="text-muted-foreground font-medium">· {{ label.secondary }}</span>
    </span>
    <div class="bg-border h-px flex-1" aria-hidden="true" />
    <span
      v-if="shownTotal !== null"
      :class="
        cn('shrink-0 font-semibold tabular-nums', shownTotal > 0 ? 'text-app-income-color' : 'text-muted-foreground')
      "
    >
      {{
        currencyCode ? formatAmountByCurrencyCode({ amount: shownTotal, currencyCode }) : formatBaseCurrency(shownTotal)
      }}
    </span>
    <div class="[@container_scroll-state(stuck:top)]:bg-border absolute inset-x-0 bottom-0 h-px" aria-hidden="true" />
  </div>
</template>
