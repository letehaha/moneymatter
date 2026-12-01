<script setup lang="ts">
import { loadBudgetLineTransactions } from '@/api/budget-plans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import TransactionRecordSkeleton from '@/components/transactions-list/transaction-record-skeleton.vue';
import TransactionsList from '@/components/transactions-list/transactions-list.vue';
import { useFormatCurrency } from '@/composable';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useCategoriesStore } from '@/stores';
import type { BudgetPlanLineTransactions, BudgetPlanPeriodViewLine } from '@bt/shared/types';
import { ArrowRightIcon, Loader2Icon } from '@lucide/vue';
import { useInfiniteQuery } from '@tanstack/vue-query';
import { useIntersectionObserver } from '@vueuse/core';
import { format, parseISO, subDays } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';

import { type PanelContext, amountToneClass } from '../helpers';
import { expandCategoryIds } from '../line-categories';

const SKELETON_ROWS = 3;
const PAGE_SIZE = 50;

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

const {
  data: allPages,
  isPending: isAllPending,
  isError: isAllError,
  isFetching: isAllFetching,
  isFetchNextPageError,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  refetch: refetchAll,
} = useInfiniteQuery({
  queryKey: computed(() => [
    ...VUE_QUERY_CACHE_KEYS.budgetPlanLineTransactions,
    props.context.planId,
    props.context.period.id,
    props.line.lineId,
    'all',
  ]),
  queryFn: ({ pageParam }) =>
    loadBudgetLineTransactions({
      planId: props.context.planId,
      periodId: props.context.period.id,
      lineId: props.line.lineId,
      limit: PAGE_SIZE,
      offset: pageParam,
    }),
  initialPageParam: 0,
  // `total` leaves out the rows dropped from its own page, so count the returned rows, not PAGE_SIZE.
  getNextPageParam: (lastPage, _pages, offset) =>
    offset + lastPage.transactions.length < lastPage.total ? offset + PAGE_SIZE : undefined,
  enabled: isAllOpen,
});
const allTransactions = computed(() => allPages.value?.pages.flatMap((page) => page.transactions) ?? []);

// Rendered only while the query is idle: fetchNextPage cancels a refetch in flight and would leave stale pages,
// and each remount makes the observer report again when the sentinel is still in view.
const sentinelRef = ref<HTMLElement | null>(null);
useIntersectionObserver(sentinelRef, ([entry]) => {
  if (entry?.isIntersecting && !isAllFetching.value) fetchNextPage();
});

const retryAll = () => (isFetchNextPageError.value ? fetchNextPage() : refetchAll());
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
    <ResponsiveDialog
      v-if="isAllOpen || (data && data.total > data.transactions.length)"
      v-model:open="isAllOpen"
      dialog-content-class="max-h-[90dvh] max-w-xl"
    >
      <template #trigger>
        <Button variant="outline" size="sm" class="w-full">
          {{ $t('budgetPlans.panel.lineTransactions.viewAll') }}
        </Button>
      </template>

      <template #title>{{ line.name }}</template>
      <template #description>{{ $t('budgetPlans.panel.transactionCount', { count: data?.total ?? 0 }) }}</template>

      <div class="grid grid-cols-1 gap-3">
        <div v-if="isAllPending" class="grid gap-2" aria-hidden="true">
          <TransactionRecordSkeleton v-for="index in SKELETON_ROWS" :key="index" />
        </div>
        <TransactionsList
          v-else-if="allTransactions.length"
          :transactions="allTransactions"
          :paginate="false"
          raw-list
          disable-grouping
        />
        <p v-else-if="!isAllError" class="text-muted-foreground text-sm">
          {{ $t('budgetPlans.panel.lineTransactions.empty') }}
        </p>

        <Callout v-if="isAllError" variant="destructive">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ $t('budgetPlans.loadError') }}</span>
            <Button size="sm" variant="outline" :disabled="isAllFetching" @click="retryAll">
              {{ $t('common.actions.retry') }}
            </Button>
          </div>
        </Callout>
        <div v-else-if="hasNextPage" class="flex h-10 items-center justify-center">
          <Loader2Icon v-if="isFetchingNextPage" class="text-muted-foreground size-4 animate-spin" />
          <span v-else-if="!isAllFetching" ref="sentinelRef" class="size-4" />
        </div>
      </div>

      <template #footer>
        <Button variant="outline" as-child>
          <RouterLink :to="transactionsLink">
            {{ $t('budgetPlans.panel.lineTransactions.openTransactions') }}
            <ArrowRightIcon class="size-4" />
          </RouterLink>
        </Button>
      </template>
    </ResponsiveDialog>
  </div>
</template>
