<script setup lang="ts">
import { loadBudgetPeriodTransactions, loadBudgetPlanTrends } from '@/api/budget-plans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import type { BudgetPlanPeriod, BudgetPlanPeriodViewLine, BudgetPlanTransactionScope } from '@bt/shared/types';
import { ChevronRightIcon } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import {
  TRENDS_FETCH_COUNT,
  amountToneClass,
  carriedShortfallCaption,
  carriedShortfallPeriods,
  formatPeriodLabel,
} from '../helpers';
import BudgetTransactionsDialog from './budget-transactions-dialog.vue';

const props = defineProps<{
  planId: string;
  period: BudgetPlanPeriod;
  scope: Exclude<BudgetPlanTransactionScope, 'unbudgeted'>;
  amount: number;
  /** Screen-reader prefix for the amount. */
  label: string;
  /** Listed above the transactions: their shortfall came from earlier periods. */
  carriedLines?: Pick<BudgetPlanPeriodViewLine, 'lineId' | 'name' | 'carriedIn'>[];
}>();

const emit = defineEmits<{ 'open-carried-line': [lineId: string] }>();

const isOpen = ref(false);

const { formatBaseCurrency, baseCurrencyDecimals } = useFormatCurrency();
const { locale } = useDateLocale();

const periodLabel = computed(() => formatPeriodLabel({ ...props.period, locale: locale.value }));
const queryKey = computed(() => [
  ...VUE_QUERY_CACHE_KEYS.budgetPlanPeriodTransactions,
  props.planId,
  props.period.id,
  props.scope,
]);

// Key and count match the side panel's trends query, so both read one cache entry.
const trendsQuery = useQuery({
  queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.budgetPlanTrends, props.planId, props.period.id]),
  queryFn: () => loadBudgetPlanTrends({ planId: props.planId, until: props.period.id, count: TRENDS_FETCH_COUNT }),
  enabled: computed(() => isOpen.value && !!props.carriedLines?.length),
});

const carriedRows = computed(() =>
  (props.carriedLines ?? []).map((line) => ({
    ...line,
    caption: carriedShortfallCaption({
      periods: carriedShortfallPeriods({
        periods: trendsQuery.data.value?.periods ?? [],
        lineId: line.lineId,
        periodId: props.period.id,
        decimals: baseCurrencyDecimals.value,
      }),
      locale: locale.value,
    }),
  })),
);

const openCarriedLine = ({ lineId }: { lineId: string }) => {
  isOpen.value = false;
  emit('open-carried-line', lineId);
};

// Without `activity` the overspent list shows no "Budget activity" column.
const loadPage = async (page: { limit: number; offset: number }) => {
  const result = await loadBudgetPeriodTransactions({
    planId: props.planId,
    periodId: props.period.id,
    scope: props.scope,
    ...page,
  });
  return props.scope === 'overspent' ? { ...result, activity: undefined } : result;
};
</script>

<template>
  <BudgetTransactionsDialog
    v-model:open="isOpen"
    :query-key="queryKey"
    :load-page="loadPage"
    :list-title="carriedLines?.length ? $t('budgetPlans.tiles.thisPeriodTransactions') : undefined"
  >
    <template #trigger>
      <Button
        variant="link"
        class="h-auto rounded-sm p-0 font-semibold text-inherit underline decoration-dotted underline-offset-2 after:absolute after:inset-0 hover:decoration-solid"
      >
        <span class="sr-only">{{ label }} </span>{{ formatBaseCurrency(amount) }}
      </Button>
    </template>
    <template #title>
      <span v-if="scope === 'overspent'" class="flex items-baseline justify-center gap-3 md:justify-between">
        {{ $t('budgetPlans.tiles.overspentLinesTitle') }}
        <span :class="cn('tabular-nums', amountToneClass({ amount }))">{{ formatBaseCurrency(amount) }}</span>
      </span>
      <template v-else>{{ scope === 'spent' ? $t('budgetPlans.tiles.spentTransactions') : label }}</template>
    </template>
    <template #description>{{ periodLabel }}</template>
    <template v-if="carriedRows.length" #lead>
      <section class="grid gap-2">
        <h3 class="text-muted-foreground text-sm font-medium">{{ $t('budgetPlans.tiles.carriedInSection') }}</h3>
        <ul class="grid gap-2">
          <li v-for="line in carriedRows" :key="line.lineId">
            <Button
              variant="ghost"
              class="bg-muted/40 h-auto w-full justify-between gap-3 rounded-lg px-4 py-3 text-left font-normal whitespace-normal hover:bg-[linear-gradient(var(--color-hover),var(--color-hover))]"
              @click="openCarriedLine({ lineId: line.lineId })"
            >
              <span class="grid min-w-0">
                <span class="truncate font-semibold">{{ line.name }}</span>
                <span class="text-muted-foreground min-h-4 truncate text-xs">
                  {{ line.caption ? $t(line.caption.key, line.caption.params) : '' }}
                </span>
              </span>
              <span class="flex shrink-0 items-center gap-2">
                <span :class="cn('font-semibold tabular-nums', amountToneClass({ amount: line.carriedIn }))">
                  {{ formatBaseCurrency(line.carriedIn) }}
                </span>
                <ChevronRightIcon class="text-muted-foreground size-4" aria-hidden="true" />
              </span>
            </Button>
          </li>
        </ul>
      </section>
    </template>
    <template #empty>{{ $t('budgetPlans.tiles.periodTransactionsEmpty') }}</template>
  </BudgetTransactionsDialog>
</template>
