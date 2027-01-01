<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import TransactionRecordSkeleton from '@/components/transactions-list/transaction-record-skeleton.vue';
import TransactionsList from '@/components/transactions-list/transactions-list.vue';
import { useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import { ROUTES_NAMES } from '@/routes/constants';
import type {
  BudgetPlanLineTransactions,
  BudgetPlanPaymentEstimate,
  BudgetPlanPeriodTransactions,
} from '@bt/shared/types';
import { ArrowRightIcon, Loader2Icon, RepeatIcon } from '@lucide/vue';
import { type QueryKey, useInfiniteQuery } from '@tanstack/vue-query';
import { createReusableTemplate, useIntersectionObserver } from '@vueuse/core';
import { parseISO } from 'date-fns';
import { computed, ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';

import { amountToneClass } from '../helpers';

const PAGE_SIZE = 50;
const SKELETON_ROWS = 3;

type TransactionPage = BudgetPlanLineTransactions &
  Partial<Pick<BudgetPlanPeriodTransactions, 'activity' | 'paymentRows'>>;

const props = defineProps<{
  queryKey: QueryKey;
  loadPage: (page: { limit: number; offset: number }) => Promise<TransactionPage>;
  /** Adds a footer button to the matching list on the Transactions page. */
  transactionsLink?: RouteLocationRaw;
  /** Labels the list when the `lead` slot puts another section above it; the list then shows only once it has rows. */
  listTitle?: string;
}>();
const open = defineModel<boolean>('open', { default: false });
const { formatBaseCurrency } = useFormatCurrency();
const { format } = useDateLocale();
const [DefineEstimateRows, EstimateRows] = createReusableTemplate<{ items?: BudgetPlanPaymentEstimate[] }>();

const {
  data,
  isPending,
  isError,
  isFetching,
  isFetchNextPageError,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  refetch,
} = useInfiniteQuery({
  queryKey: computed(() => props.queryKey),
  queryFn: ({ pageParam }) => props.loadPage({ limit: PAGE_SIZE, offset: pageParam }),
  initialPageParam: 0,
  // The endpoint subtracts dropped rows on this page from total.
  getNextPageParam: (lastPage, _pages, offset) =>
    offset + (lastPage.paymentRows?.length ?? lastPage.transactions.length) < lastPage.total
      ? offset + PAGE_SIZE
      : undefined,
  enabled: open,
});
const transactions = computed(() => data.value?.pages.flatMap((page) => page.transactions) ?? []);
const estimates = computed(() => {
  const beforeTransaction = new Map<string, BudgetPlanPaymentEstimate[]>();
  let trailing: BudgetPlanPaymentEstimate[] = [];
  for (const row of data.value?.pages.flatMap((page) => page.paymentRows ?? []) ?? []) {
    if ('estimate' in row) {
      trailing.push(row.estimate);
    } else if (trailing.length) {
      beforeTransaction.set(row.transactionId, trailing);
      trailing = [];
    }
  }
  return { beforeTransaction, trailing };
});
const hasRows = computed(() => transactions.value.length > 0 || estimates.value.trailing.length > 0);
const activity = computed(() =>
  Object.fromEntries(data.value?.pages.flatMap((page) => Object.entries(page.activity ?? {})) ?? []),
);
const sentinelRef = ref<HTMLElement | null>(null);
useIntersectionObserver(sentinelRef, ([entry]) => {
  if (entry?.isIntersecting && !isFetching.value) fetchNextPage();
});

const retry = () => (isFetchNextPageError.value ? fetchNextPage() : refetch());
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-h-[90dvh] max-w-xl">
    <template #trigger><slot name="trigger" /></template>
    <template #title><slot name="title" /></template>
    <template #description><slot name="description" /></template>

    <DefineEstimateRows v-slot="{ items }">
      <ul v-if="items?.length" class="divide-border divide-y text-sm">
        <li v-for="item in items" :key="`${item.subscriptionId}:${item.date}`" class="flex items-center gap-3 py-2">
          <RepeatIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <RouterLink
              :to="{ name: ROUTES_NAMES.plannedSubscriptionDetails, params: { id: item.subscriptionId } }"
              class="block truncate hover:underline"
            >
              {{ item.name }}
            </RouterLink>
            <span class="text-muted-foreground text-xs">{{ format(parseISO(item.date), 'd MMM') }}</span>
          </div>
          <span class="shrink-0 font-medium tabular-nums" :class="amountToneClass({ amount: item.amount })">
            {{ formatBaseCurrency(item.amount) }}
          </span>
        </li>
      </ul>
    </DefineEstimateRows>

    <div class="grid grid-cols-1 gap-6">
      <slot name="lead" />

      <div class="grid grid-cols-1 gap-3">
        <h3 v-if="listTitle && hasRows" class="text-muted-foreground text-sm font-medium">
          {{ listTitle }}
        </h3>
        <div v-if="isPending && !listTitle" class="grid gap-2" aria-hidden="true">
          <TransactionRecordSkeleton v-for="index in SKELETON_ROWS" :key="index" />
        </div>
        <template v-else-if="hasRows">
          <TransactionsList
            v-if="transactions.length"
            :transactions="transactions"
            :paginate="false"
            raw-list
            disable-grouping
            tags-variant="rails"
          >
            <template #before-transaction="{ tx }">
              <EstimateRows :items="estimates.beforeTransaction.get(tx.id)" />
            </template>
            <template #row-trailing="{ tx }">
              <div v-if="activity[tx.id] !== undefined" class="shrink-0 text-right text-xs">
                <span class="text-muted-foreground block">{{ $t('budgetPlans.tiles.budgetActivity') }}</span>
                <span class="text-sm font-medium tabular-nums">{{ formatBaseCurrency(activity[tx.id]!) }}</span>
              </div>
            </template>
          </TransactionsList>
          <EstimateRows :items="estimates.trailing" />
        </template>
        <p v-else-if="!isError && !listTitle" class="text-muted-foreground text-sm">
          <slot name="empty">{{ $t('budgetPlans.panel.lineTransactions.empty') }}</slot>
        </p>

        <Callout v-if="isError" variant="destructive">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span>{{ $t('budgetPlans.loadError') }}</span>
            <Button size="sm" variant="outline" :disabled="isFetching" @click="retry">
              {{ $t('common.actions.retry') }}
            </Button>
          </div>
        </Callout>
        <div v-else-if="hasNextPage" class="flex h-10 items-center justify-center">
          <Loader2Icon v-if="isFetchingNextPage" class="text-muted-foreground size-4 animate-spin" />
          <span v-else-if="!isFetching" ref="sentinelRef" class="size-4" />
        </div>
      </div>
    </div>

    <template v-if="transactionsLink" #footer>
      <Button variant="outline" as-child>
        <RouterLink :to="transactionsLink">
          {{ $t('budgetPlans.panel.lineTransactions.openTransactions') }}
          <ArrowRightIcon class="size-4" />
        </RouterLink>
      </Button>
    </template>
  </ResponsiveDialog>
</template>
