<script setup lang="ts">
import { useFormatCurrency } from '@/composable';
import { cn } from '@/lib/utils';
import { computed } from 'vue';

import { type LineAmounts, WITHOUT_ACTIVITY_CELL_CLASS, spentSummaryOf } from '../helpers';

/** `brief`: exceptions only, plus the spend while the Activity column is hidden. */
const props = defineProps<{ line: LineAmounts; brief?: boolean }>();

const { formatShortBaseCurrency } = useFormatCurrency();

const summary = computed(() => spentSummaryOf({ line: props.line }));
</script>

<template>
  <span class="text-muted-foreground tabular-nums">
    <template v-if="summary.kind === 'unfunded'">{{ $t('budgetPlans.grid.notFunded') }}</template>
    <template v-else-if="brief">
      <span v-if="summary.kind === 'overspent'" class="text-app-expense-color font-semibold">
        {{ $t('budgetPlans.grid.overBy', { amount: formatShortBaseCurrency({ amount: summary.overBy }) }) }}
      </span>
      <span v-else-if="line.activity < 0" :class="WITHOUT_ACTIVITY_CELL_CLASS">
        {{ $t('budgetPlans.grid.spentAmount', { amount: formatShortBaseCurrency({ amount: -line.activity }) }) }}
      </span>
    </template>
    <template v-else>
      <span
        :class="
          cn(
            summary.kind === 'overspent' && 'text-app-expense-color font-semibold',
            summary.kind === 'used' && summary.used > 0 && 'text-foreground font-semibold',
          )
        "
      >
        {{
          summary.kind === 'overspent'
            ? $t('budgetPlans.grid.overBy', { amount: formatShortBaseCurrency({ amount: summary.overBy }) })
            : $t('budgetPlans.grid.percentUsed', { percent: summary.percent })
        }}
      </span>
      ·
      {{
        $t('budgetPlans.panel.spentOfTotal', {
          spent: formatShortBaseCurrency({ amount: summary.used }),
          total: formatShortBaseCurrency({ amount: summary.funded }),
        })
      }}
    </template>
  </span>
</template>
