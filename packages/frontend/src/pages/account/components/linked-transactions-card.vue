<script setup lang="ts">
import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { Button } from '@/components/lib/ui/button';
import TransactionsList from '@/components/transactions-list/transactions-list.vue';
import { useInfiniteQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

const PAGE_SIZE = 10;

const props = defineProps<{
  /** The asset's or vehicle's account. */
  accountId: string;
}>();

const {
  data,
  isPending,
  isLoadingError,
  isFetchNextPageError,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  refetch,
} = useInfiniteQuery({
  queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.linkedAssetTransactions, props.accountId]),
  queryFn: ({ pageParam }) =>
    loadTransactions({ linkedAssetId: props.accountId, limit: PAGE_SIZE, offset: pageParam * PAGE_SIZE }),
  initialPageParam: 0,
  getNextPageParam: (lastPage, pages) => (lastPage.length < PAGE_SIZE ? undefined : pages.length),
});

const transactions = computed(() => data.value?.pages.flat() ?? []);
</script>

<template>
  <section class="bg-card rounded-2xl border p-5 shadow-xs" data-testid="linked-transactions-card">
    <h3 class="mb-3 text-base font-semibold tracking-tight">{{ $t('pages.account.linkedTransactions.title') }}</h3>

    <div v-if="isPending" class="bg-muted/30 h-16 animate-pulse rounded-lg"></div>

    <div v-else-if="isLoadingError" class="flex flex-wrap items-center justify-between gap-2" role="alert">
      <p class="text-destructive-text text-sm">{{ $t('pages.account.linkedTransactions.loadError') }}</p>
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>

    <p v-else-if="transactions.length === 0" class="text-muted-foreground text-sm">
      {{ $t('pages.account.linkedTransactions.empty') }}
    </p>

    <template v-else>
      <TransactionsList :transactions="transactions" :paginate="false" raw-list disable-grouping show-account />
      <p v-if="isFetchNextPageError" class="text-destructive-text mt-3 text-sm" role="alert">
        {{ $t('pages.account.linkedTransactions.loadError') }}
      </p>
      <Button
        v-if="hasNextPage"
        variant="outline"
        size="sm"
        class="mt-3 w-full"
        :disabled="isFetchingNextPage"
        :loading="isFetchingNextPage"
        @click="fetchNextPage()"
      >
        {{ $t('pages.account.linkedTransactions.loadMore') }}
      </Button>
    </template>
  </section>
</template>
