<script setup lang="ts">
import { useFormatCurrency } from '@/composable';
import { computed } from 'vue';

import { type PanelContext, availablePillClass, safeToSpend } from '../helpers';

const props = defineProps<{ context: PanelContext }>();

const { formatBaseCurrency, baseCurrencyDecimals } = useFormatCurrency();

const rows = computed(() => [
  { operator: '→', labelKey: 'budgetPlans.panel.carriedOver', amount: props.context.figures.carriedIn },
  { operator: '+', labelKey: 'budgetPlans.grid.assigned', amount: props.context.figures.assigned },
  ...(props.context.figures.autoAssigned
    ? [{ operator: '+', labelKey: 'budgetPlans.panel.autoCovered', amount: props.context.figures.autoAssigned }]
    : []),
  { operator: '+', labelKey: 'budgetPlans.grid.activity', amount: props.context.figures.activity },
]);

// A later period carries over money that this period's bills will still take, so only the current one is judged.
const safe = computed(() => {
  const { period, scheduled, figures } = props.context;
  if (!period.isCurrent || !scheduled) return null;
  return safeToSpend({
    items: scheduled.items,
    available: figures.available,
    decimals: baseCurrencyDecimals.value,
  });
});
</script>

<template>
  <div class="grid gap-2 text-sm">
    <div v-for="row in rows" :key="row.labelKey" class="flex min-w-0 items-center justify-between gap-3">
      <span class="flex min-w-0 items-center gap-2">
        <span class="text-muted-foreground w-3 text-xs">{{ row.operator }}</span>
        <span class="truncate">{{ $t(row.labelKey) }}</span>
      </span>
      <span class="tabular-nums">{{ formatBaseCurrency(row.amount) }}</span>
    </div>

    <div class="border-border flex min-w-0 items-center justify-between gap-3 border-t pt-2 font-medium">
      <span class="flex min-w-0 items-center gap-2">
        <span class="text-muted-foreground w-3 text-xs">=</span>
        <span class="truncate">{{ $t('budgetPlans.grid.available') }}</span>
      </span>
      <span :class="availablePillClass({ amount: context.figures.available })">
        {{ formatBaseCurrency(context.figures.available) }}
      </span>
    </div>

    <template v-if="safe">
      <div class="flex min-w-0 items-center justify-between gap-3">
        <span class="flex min-w-0 items-center gap-2">
          <span class="text-muted-foreground w-3 text-xs">−</span>
          <span class="truncate">{{ $t('budgetPlans.panel.upcomingExpenses') }}</span>
        </span>
        <span class="tabular-nums">{{ formatBaseCurrency(safe.upcoming) }}</span>
      </div>
      <div class="border-border flex min-w-0 items-center justify-between gap-3 border-t pt-2 font-medium">
        <span class="flex min-w-0 items-center gap-2">
          <span class="text-muted-foreground w-3 text-xs">=</span>
          <span class="truncate">{{ $t('budgetPlans.panel.safeToSpend') }}</span>
        </span>
        <span :class="availablePillClass({ amount: safe.amount })">{{ formatBaseCurrency(safe.amount) }}</span>
      </div>
    </template>
  </div>
</template>
