<script setup lang="ts">
import { loadBudgetPeriodTransactions } from '@/api/budget-plans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { useDateLocale } from '@/composable/use-date-locale';
import { ROUTES_NAMES } from '@/routes/constants';
import { useCategoriesStore } from '@/stores';
import type { BudgetPlanPeriodView } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

import { formatPeriodLabel, periodTransactionsQuery } from '../helpers';
import { unbudgetedCategoryIds } from '../line-categories';
import BudgetTransactionsDialog from './budget-transactions-dialog.vue';

const props = defineProps<{
  planId: string;
  view: BudgetPlanPeriodView;
  accountIds: string[];
  ignoredCategoryIds: string[];
  /** A root category from `view.unbudgeted`. */
  categoryId: string;
}>();
const open = defineModel<boolean>('open', { default: false });

const { locale } = useDateLocale();
const { categoriesMap, formattedCategories } = storeToRefs(useCategoriesStore());

const queryKey = computed(() => [
  ...VUE_QUERY_CACHE_KEYS.budgetPlanPeriodTransactions,
  props.planId,
  props.view.period.id,
  'unbudgeted',
  props.categoryId,
]);

// Leaves `activity` out: the dialog shows a "Budget activity" column for it.
const loadPage = async (page: { limit: number; offset: number }) => {
  const { total, transactions } = await loadBudgetPeriodTransactions({
    planId: props.planId,
    periodId: props.view.period.id,
    scope: 'unbudgeted',
    categoryId: props.categoryId,
    ...page,
  });
  return { total, transactions };
};

const transactionsLink = computed(() => {
  const categoryIds = unbudgetedCategoryIds({
    rootId: props.categoryId,
    lines: props.view.lines,
    ignoredCategoryIds: props.ignoredCategoryIds,
    categories: formattedCategories.value,
  });
  // An empty filter would open every transaction of the period.
  if (!categoryIds.length) return undefined;
  return {
    name: ROUTES_NAMES.transactions,
    query: periodTransactionsQuery({ period: props.view.period, categoryIds, accountIds: props.accountIds }),
  };
});
</script>

<template>
  <BudgetTransactionsDialog
    v-model:open="open"
    :query-key="queryKey"
    :load-page="loadPage"
    :transactions-link="transactionsLink"
  >
    <template #title>{{ categoriesMap[categoryId]?.name }}</template>
    <template #description>{{ formatPeriodLabel({ ...view.period, locale }) }}</template>
    <template #empty>{{ $t('budgetPlans.tiles.periodTransactionsEmpty') }}</template>
  </BudgetTransactionsDialog>
</template>
