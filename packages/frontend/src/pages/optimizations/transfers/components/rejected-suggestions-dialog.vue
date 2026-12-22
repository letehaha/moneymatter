<script setup lang="ts">
import { linkTransactions, restoreTransferSuggestion } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const/vue-query';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import TransactionRecord from '@/components/transactions-list/transaction-record.vue';
import { extractApiErrorMessage } from '@/js/errors';
import { cn } from '@/lib/utils';
import type { TransferSuggestionDismissal, TransferSuggestionPair } from '@bt/shared/types';
import { ArrowRightIcon, LinkIcon, LoaderCircleIcon, Undo2Icon } from '@lucide/vue';
import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { useIntersectionObserver } from '@vueuse/core';
import { format } from 'date-fns';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { getConfidenceColors } from './scan-items';
import { useRejectedSuggestions } from './use-rejected-suggestions';

const open = defineModel<boolean>('open', { required: true });

const emit = defineEmits<{
  linked: [pair: TransferSuggestionPair];
  restored: [];
}>();

const { t } = useI18n();
const queryClient = useQueryClient();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();

const {
  items,
  isFetched,
  isLoadingError,
  isFetchNextPageError,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  refetch,
} = useRejectedSuggestions();

const groups = computed(() => {
  const byDay = new Map<string, TransferSuggestionDismissal[]>();
  for (const item of items.value) {
    const day = format(new Date(item.dismissedAt), 'd MMM y');
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  }
  return [...byDay].map(([label, dayItems]) => ({ label, items: dayItems }));
});

const toPair = (item: TransferSuggestionDismissal): TransferSuggestionPair => ({
  expenseId: item.expense.id,
  incomeId: item.income.id,
});
const pairKey = (item: TransferSuggestionDismissal) => `${item.expense.id}:${item.income.id}`;

const sentinelRef = ref<HTMLElement | null>(null);
useIntersectionObserver(sentinelRef, ([entry]) => {
  if (entry?.isIntersecting && hasNextPage.value && !isFetchingNextPage.value) fetchNextPage();
});

const pendingKey = ref<string | null>(null);

const restoreMutation = useMutation({
  mutationFn: (pair: TransferSuggestionPair) =>
    restoreTransferSuggestion({ expenseTransactionId: pair.expenseId, incomeTransactionId: pair.incomeId }),
  onSuccess: () => {
    addSuccessNotification(t('optimizations.transferSuggestions.rejected.notifications.restoreSuccess'));
    emit('restored');
  },
  onError: () => addErrorNotification(t('optimizations.transferSuggestions.rejected.notifications.restoreError')),
  onSettled: () => {
    pendingKey.value = null;
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.transferSuggestionDismissals });
  },
});

const linkMutation = useMutation({
  mutationFn: (pair: TransferSuggestionPair) => linkTransactions({ ids: [[pair.expenseId, pair.incomeId]] }),
  onSuccess: (_data, pair) => {
    addSuccessNotification(t('optimizations.transferSuggestions.notifications.linkSuccess'));
    emit('linked', pair);
  },
  onError: (error) =>
    addErrorNotification(
      extractApiErrorMessage(error) || t('optimizations.transferSuggestions.notifications.linkError'),
    ),
  onSettled: () => {
    pendingKey.value = null;
    queryClient.invalidateQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });
  },
});

function runFor({ item, action }: { item: TransferSuggestionDismissal; action: 'restore' | 'link' }) {
  pendingKey.value = `${action}:${pairKey(item)}`;
  (action === 'restore' ? restoreMutation : linkMutation).mutate(toPair(item));
}
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-3xl">
    <template #title>{{ $t('optimizations.transferSuggestions.rejected.title') }}</template>
    <template #description>{{ $t('optimizations.transferSuggestions.rejected.description') }}</template>

    <div class="@container grid gap-5 pb-2">
      <div v-if="isLoadingError" class="flex flex-col items-center gap-3 py-10 text-center">
        <p class="text-muted-foreground text-sm">{{ $t('optimizations.transferSuggestions.rejected.loadError') }}</p>
        <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
      </div>

      <div v-else-if="!isFetched" class="grid gap-2">
        <div v-for="i in 3" :key="i" class="bg-muted h-28 animate-pulse rounded-lg" />
      </div>

      <div v-else-if="items.length === 0" class="flex flex-col items-center py-10 text-center">
        <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
          <Undo2Icon class="text-muted-foreground size-6" />
        </div>
        <h3 class="mb-2 text-lg font-semibold">{{ $t('optimizations.transferSuggestions.rejected.empty.title') }}</h3>
        <p class="text-muted-foreground max-w-md text-sm">
          {{ $t('optimizations.transferSuggestions.rejected.empty.description') }}
        </p>
      </div>

      <template v-else>
        <section v-for="group in groups" :key="group.label" class="grid gap-2">
          <h3 class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">{{ group.label }}</h3>

          <div v-for="item in group.items" :key="pairKey(item)" class="grid gap-1 rounded-lg border p-1.5">
            <div class="grid items-center gap-x-1 @xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <TransactionRecord :tx="item.expense" :as-button="false" tags-variant="rails" />
              <ArrowRightIcon class="text-muted-foreground mx-auto size-4 rotate-90 @xl:rotate-0" />
              <TransactionRecord :tx="item.income" :as-button="false" tags-variant="rails" />
            </div>

            <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 pb-1">
              <span
                :class="
                  cn(
                    'flex items-center gap-1.5 text-xs font-semibold tabular-nums',
                    getConfidenceColors({ confidence: item.confidence }).text,
                  )
                "
              >
                <span :class="cn('size-2 rounded-full', getConfidenceColors({ confidence: item.confidence }).bg)" />
                {{ $t('optimizations.transferSuggestions.rejected.score', { score: item.confidence }) }}
              </span>
              <span class="text-muted-foreground text-xs">
                {{
                  $t('optimizations.transferSuggestions.rejected.rejectedAt', {
                    time: format(new Date(item.dismissedAt), 'HH:mm'),
                  })
                }}
              </span>

              <div class="ml-auto flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  :disabled="pendingKey !== null"
                  @click="runFor({ item, action: 'restore' })"
                >
                  <LoaderCircleIcon v-if="pendingKey === `restore:${pairKey(item)}`" class="size-4 animate-spin" />
                  <Undo2Icon v-else class="size-4" />
                  {{ $t('optimizations.transferSuggestions.rejected.restore') }}
                </Button>
                <Button size="sm" :disabled="pendingKey !== null" @click="runFor({ item, action: 'link' })">
                  <LoaderCircleIcon v-if="pendingKey === `link:${pairKey(item)}`" class="size-4 animate-spin" />
                  <LinkIcon v-else class="size-4" />
                  {{ $t('common.actions.link') }}
                </Button>
              </div>
            </div>
          </div>
        </section>

        <div v-if="isFetchNextPageError" class="flex items-center justify-center gap-3 p-3">
          <p class="text-muted-foreground text-sm">{{ $t('optimizations.transferSuggestions.rejected.loadError') }}</p>
          <Button variant="outline" size="sm" @click="fetchNextPage()">{{ $t('common.actions.retry') }}</Button>
        </div>
        <div v-else-if="hasNextPage" ref="sentinelRef" class="flex justify-center p-3">
          <LoaderCircleIcon class="text-muted-foreground size-5 animate-spin" />
        </div>
      </template>
    </div>
  </ResponsiveDialog>
</template>
