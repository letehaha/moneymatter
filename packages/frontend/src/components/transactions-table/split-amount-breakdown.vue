<script setup lang="ts">
import { getTransactionLegs } from '@/common/utils/transaction-legs';
import CurrencyAmount from '@/components/common/currency-amount.vue';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import { Button } from '@/components/lib/ui/button';
import { cn } from '@/lib/utils';
import { useCategoriesStore } from '@/stores';
import { type LegFilters, legMatchesFilters } from '@bt/shared/transactions/leg-filters';
import type { TransactionModel } from '@bt/shared/types';
import { SplitIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

const props = defineProps<{
  transaction: TransactionModel;
  /** The list's category and tag filters; with a matched share, the parts they match stand out. */
  filters?: LegFilters;
}>();

const { categoriesMap } = storeToRefs(useCategoriesStore());

const isFiltered = computed(() => props.transaction.matchedAmount != null && !!props.filters);

const parts = computed(() =>
  getTransactionLegs({ transaction: props.transaction }).map((leg) => ({
    ...leg,
    category: categoriesMap.value[leg.categoryId],
    isMatched:
      isFiltered.value &&
      legMatchesFilters({
        leg: { categoryId: leg.categoryId, tagIds: leg.tags.map((tag) => tag.id) },
        filters: props.filters!,
      }),
  })),
);
</script>

<template>
  <ResponsiveTooltip :delay-duration="100" content-class-name="max-w-96">
    <Button
      variant="ghost"
      size="icon-sm"
      class="text-muted-foreground shrink-0 hover:bg-transparent"
      :aria-label="$t('transactions.table.splitBreakdown.label')"
      @click.stop
    >
      <SplitIcon class="size-3.5" />
    </Button>
    <template #content>
      <div class="flex min-w-56 flex-col gap-1.5 text-sm">
        <div class="flex items-center justify-between gap-4 border-b pb-1.5 font-medium">
          <span>{{ $t('transactions.table.splitBreakdown.total') }}</span>
          <span class="tabular-nums"><CurrencyAmount :amount="transaction.amount" :owner="transaction" /></span>
        </div>
        <div
          v-for="part in parts"
          :key="part.key"
          :class="cn('flex items-center gap-2', isFiltered && (part.isMatched ? 'font-medium' : 'opacity-50'))"
        >
          <span class="size-2 shrink-0 rounded-full" :style="{ backgroundColor: part.category?.color }" />
          <span class="truncate">{{ part.category?.name ?? $t('common.labels.unknown') }}</span>
          <span
            v-for="tag in part.tags"
            :key="tag.id"
            class="shrink-0 rounded-full px-1.5 text-xs font-medium text-white/90"
            :style="{ backgroundColor: tag.color }"
          >
            {{ tag.name }}
          </span>
          <span class="ml-auto pl-3 tabular-nums"><CurrencyAmount :amount="part.amount" :owner="transaction" /></span>
        </div>
      </div>
    </template>
  </ResponsiveTooltip>
</template>
