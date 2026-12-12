<script setup lang="ts">
import { loadBudgetLineTransactions } from '@/api/budget-plans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { Button } from '@/components/lib/ui/button';
import TransactionRecordSkeleton from '@/components/transactions-list/transaction-record-skeleton.vue';
import TransactionsList from '@/components/transactions-list/transactions-list.vue';
import { useFormatCurrency } from '@/composable';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useCategoriesStore } from '@/stores';
import type { BudgetPlanLineTransactions, BudgetPlanPeriodViewLine } from '@bt/shared/types';
import { ArrowRightIcon } from '@lucide/vue';
import { format, parseISO, subDays } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';

import { type PanelContext, amountToneClass } from '../helpers';
import { expandCategoryIds } from '../line-categories';
import BudgetTransactionsDialog from './budget-transactions-dialog.vue';

const SKELETON_ROWS = 3;

const props = defineProps<{
  context: PanelContext;
  line: BudgetPlanPeriodViewLine;
  accountIds: string[];
  data?: BudgetPlanLineTransactions;
  isLoading: boolean;
}>();

const { formatBaseCurrency } = useFormatCurrency();
const { formattedCategories } = storeToRefs(useCategoriesStore());

// The records filters only approximate the fold: they miss its transfer and refund rules.
const transactionsLink = computed(() => ({
  name: ROUTES_NAMES.transactions,
  query: {
    categoryIds: expandCategoryIds({ categoryIds: props.line.categoryIds, categories: formattedCategories.value }),
    accountIds: props.accountIds,
    start: props.context.period.startDate,
    // `endDate` is exclusive; the records filter reads `end` as an inclusive day.
    end: format(subDays(parseISO(props.context.period.endDate), 1), 'yyyy-MM-dd'),
  },
}));

const isAllOpen = ref(false);

const loadPage = ({ limit, offset }: { limit: number; offset: number }) =>
  loadBudgetLineTransactions({
    planId: props.context.planId,
    periodId: props.context.period.id,
    lineId: props.line.lineId,
    limit,
    offset,
  });
</script>

<template>
  <div class="grid grid-cols-1 gap-3 text-sm">
    <div v-if="isLoading" class="grid gap-2" aria-hidden="true">
      <TransactionRecordSkeleton v-for="index in SKELETON_ROWS" :key="index" />
    </div>

    <p v-else-if="!data?.total" class="text-muted-foreground">
      {{ $t('budgetPlans.panel.lineTransactions.empty') }}
    </p>

    <template v-else>
      <div class="flex min-w-0 items-center justify-between gap-2">
        <span class="bg-muted shrink-0 rounded-full px-2 py-0.5 text-xs font-medium">
          {{ $t('budgetPlans.panel.transactionCount', { count: data.total }) }}
        </span>
        <span :class="cn('font-semibold tabular-nums', amountToneClass({ amount: line.activity }))">
          {{ formatBaseCurrency(line.activity) }}
        </span>
      </div>

      <TransactionsList
        :transactions="data.transactions"
        :paginate="false"
        raw-list
        disable-grouping
        tags-variant="rails"
      />
    </template>

    <!-- `isAllOpen` keeps an open dialog mounted when an edit inside it drops the total. -->
    <BudgetTransactionsDialog
      v-if="isAllOpen || (data && data.total > data.transactions.length)"
      v-model:open="isAllOpen"
      :query-key="[
        ...VUE_QUERY_CACHE_KEYS.budgetPlanLineTransactions,
        context.planId,
        context.period.id,
        line.lineId,
        'all',
      ]"
      :load-page="loadPage"
    >
      <template #trigger>
        <Button variant="outline" size="sm" class="w-full">
          {{ $t('budgetPlans.panel.lineTransactions.viewAll') }}
        </Button>
      </template>

      <template #title>{{ line.name }}</template>
      <template #description>{{ $t('budgetPlans.panel.transactionCount', { count: data?.total ?? 0 }) }}</template>

      <template #footer>
        <Button variant="outline" as-child>
          <RouterLink :to="transactionsLink">
            {{ $t('budgetPlans.panel.lineTransactions.openTransactions') }}
            <ArrowRightIcon class="size-4" />
          </RouterLink>
        </Button>
      </template>
    </BudgetTransactionsDialog>
  </div>
</template>
