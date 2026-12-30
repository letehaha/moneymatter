<script setup lang="ts">
import { useFormatCurrency } from '@/composable';
import { computed } from 'vue';

import { type PanelContext, availablePillClass, safeToSpend } from '../helpers';

const props = defineProps<{ context: PanelContext }>();

const { formatBaseCurrency, baseCurrencyDecimals } = useFormatCurrency();

const rows = computed(() => {
  const { figures, period, scheduled } = props.context;
  // A later period's carry-over still holds money the current period's bills will take, so only the current one is judged.
  const safe =
    period.isCurrent && scheduled
      ? safeToSpend({ items: scheduled.items, available: figures.available, decimals: baseCurrencyDecimals.value })
      : null;
  return [
    { operator: '→', labelKey: 'budgetPlans.panel.carriedOver', amount: figures.carriedIn },
    { operator: '+', labelKey: 'budgetPlans.grid.assigned', amount: figures.assigned },
    ...(figures.autoAssigned
      ? [{ operator: '+', labelKey: 'budgetPlans.panel.autoCovered', amount: figures.autoAssigned }]
      : []),
    { operator: '+', labelKey: 'budgetPlans.grid.activity', amount: figures.activity },
    { operator: '=', labelKey: 'budgetPlans.grid.available', amount: figures.available, isTotal: true },
    ...(safe
      ? [
          { operator: '−', labelKey: 'budgetPlans.panel.upcomingExpenses', amount: safe.upcoming },
          { operator: '=', labelKey: 'budgetPlans.panel.safeToSpend', amount: safe.amount, isTotal: true },
        ]
      : []),
  ];
});
</script>

<template>
  <div class="grid gap-2 text-sm">
    <div
      v-for="row in rows"
      :key="row.labelKey"
      :class="[
        'flex min-w-0 items-center justify-between gap-3',
        row.isTotal && 'border-border border-t pt-2 font-medium',
      ]"
    >
      <span class="flex min-w-0 items-center gap-2">
        <span class="text-muted-foreground w-3 text-xs">{{ row.operator }}</span>
        <span class="truncate">{{ $t(row.labelKey) }}</span>
      </span>
      <span :class="row.isTotal ? availablePillClass({ amount: row.amount }) : 'tabular-nums'">
        {{ formatBaseCurrency(row.amount) }}
      </span>
    </div>
  </div>
</template>
