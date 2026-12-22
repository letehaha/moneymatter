<script setup lang="ts">
import { useFormatCurrency } from '@/composable';
import { cn } from '@/lib/utils';
import { computed } from 'vue';

import { type PanelContext, amountToneClass } from '../helpers';

const SKELETON_ROWS = 4;

const props = defineProps<{ context: PanelContext; isLoading: boolean }>();

const { formatBaseCurrency } = useFormatCurrency();

const forecast = computed(() => props.context.cashSummary?.cashForecast);

const rows = computed(() => {
  const value = forecast.value;
  if (!value) return [];
  return [
    { label: 'budgetPlans.cashForecast.openingBalance', amount: value.openingBalance },
    { label: 'budgetPlans.cashForecast.income', amount: value.income },
    { label: 'budgetPlans.cashForecast.spending', amount: -value.spending },
    ...(value.otherMovements
      ? [{ label: 'budgetPlans.cashForecast.otherMovements', amount: value.otherMovements }]
      : []),
  ];
});
</script>

<template>
  <div v-if="isLoading" class="grid animate-pulse gap-2" aria-hidden="true">
    <div v-for="index in SKELETON_ROWS" :key="index" class="bg-muted h-5 rounded" />
  </div>

  <p v-else-if="!forecast" class="text-muted-foreground text-sm">
    {{ $t('budgetPlans.cashForecast.currentPeriodOnly') }}
  </p>

  <div v-else class="grid gap-3 text-sm">
    <dl class="grid grid-cols-[minmax(0,1fr)_max-content] items-baseline gap-x-4 gap-y-2">
      <div v-for="row in rows" :key="row.label" class="col-span-2 grid grid-cols-subgrid">
        <dt class="text-muted-foreground">{{ $t(row.label) }}</dt>
        <dd class="text-right tabular-nums">{{ formatBaseCurrency(row.amount) }}</dd>
      </div>
      <div class="border-border col-span-2 grid grid-cols-subgrid border-t pt-2 font-semibold">
        <dt>{{ $t('budgetPlans.cashForecast.title') }}</dt>
        <dd :class="cn('text-right tabular-nums', amountToneClass({ amount: forecast.closingBalance }))">
          {{ formatBaseCurrency(forecast.closingBalance) }}
        </dd>
      </div>
      <div class="col-span-2 grid grid-cols-subgrid">
        <dt class="text-muted-foreground">{{ $t('budgetPlans.cashForecast.netCashFlow') }}</dt>
        <dd class="text-right font-semibold tabular-nums">
          {{ formatBaseCurrency(forecast.closingBalance - forecast.openingBalance) }}
        </dd>
      </div>
    </dl>
    <p class="text-muted-foreground">{{ $t('budgetPlans.cashForecast.hint') }}</p>
  </div>
</template>
