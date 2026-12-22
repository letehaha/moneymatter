<script setup lang="ts">
import { loadBudgetPeriodTransactions } from '@/api/budget-plans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import type { BudgetPlanPeriod, BudgetPlanTransactionScope } from '@bt/shared/types';
import { computed } from 'vue';

import { formatPeriodLabel } from '../helpers';
import BudgetTransactionsDialog from './budget-transactions-dialog.vue';

const TITLE_KEYS = {
  spent: 'budgetPlans.tiles.spentTransactions',
  overspent: 'budgetPlans.tiles.overspentTransactions',
} as const satisfies Partial<Record<BudgetPlanTransactionScope, string>>;

const props = defineProps<{
  planId: string;
  period: BudgetPlanPeriod;
  scope: Exclude<BudgetPlanTransactionScope, 'unbudgeted'>;
  amount: number;
  /** Screen-reader prefix for the amount. */
  label: string;
}>();

const { formatBaseCurrency } = useFormatCurrency();
const { locale } = useDateLocale();

const periodLabel = computed(() => formatPeriodLabel({ ...props.period, locale: locale.value }));
const queryKey = computed(() => [
  ...VUE_QUERY_CACHE_KEYS.budgetPlanPeriodTransactions,
  props.planId,
  props.period.id,
  props.scope,
]);

const loadPage = (page: { limit: number; offset: number }) =>
  loadBudgetPeriodTransactions({ planId: props.planId, periodId: props.period.id, scope: props.scope, ...page });
</script>

<template>
  <BudgetTransactionsDialog :query-key="queryKey" :load-page="loadPage">
    <template #trigger>
      <Button
        variant="link"
        class="h-auto rounded-sm p-0 font-semibold text-inherit underline decoration-dotted underline-offset-2 after:absolute after:inset-0 hover:decoration-solid"
      >
        <span class="sr-only">{{ label }} </span>{{ formatBaseCurrency(amount) }}
      </Button>
    </template>
    <template #title>{{ scope === 'spent' || scope === 'overspent' ? $t(TITLE_KEYS[scope]) : label }}</template>
    <template #description>
      {{ periodLabel }}
      <span v-if="scope === 'overspent'" class="block">{{ $t('budgetPlans.tiles.overspentTransactionsHint') }}</span>
    </template>
    <template #empty>{{ $t('budgetPlans.tiles.periodTransactionsEmpty') }}</template>
  </BudgetTransactionsDialog>
</template>
