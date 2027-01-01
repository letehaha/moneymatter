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
  <span
    :class="
      cn(
        'text-muted-foreground tabular-nums',
        !brief && 'grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-2.5',
      )
    "
  >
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
      <template v-if="summary.kind === 'overspent' || summary.used > 0">
        <span
          :class="
            cn(
              summary.kind === 'overspent' && 'text-app-expense-color font-semibold',
              summary.kind === 'used' && 'text-foreground font-semibold',
            )
          "
        >
          {{
            summary.kind === 'overspent'
              ? $t('budgetPlans.grid.overBy', { amount: formatShortBaseCurrency({ amount: summary.overBy }) })
              : $t('budgetPlans.grid.percentUsed', { percent: summary.percent })
          }}
        </span>
        <span v-if="summary.funded > 0" class="bg-muted-foreground/40 h-3 w-px" aria-hidden="true" />
      </template>
      <i18n-t v-if="summary.funded > 0" keypath="budgetPlans.panel.spentOfTotal" tag="span" class="truncate">
        <template #spent>
          <span :class="cn(summary.used > 0 && 'text-foreground')">{{
            formatShortBaseCurrency({ amount: summary.used })
          }}</span>
        </template>
        <template #total>{{ formatShortBaseCurrency({ amount: summary.funded }) }}</template>
      </i18n-t>
    </template>
  </span>
</template>
