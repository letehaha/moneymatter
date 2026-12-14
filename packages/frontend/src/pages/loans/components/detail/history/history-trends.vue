<template>
  <div>
    <div class="text-muted-foreground text-xs font-semibold tracking-wide uppercase">{{ header }}</div>
    <HistoryTrendRow
      v-for="row in rows"
      :key="row.part"
      :part="row.part"
      :points="row.points"
      :drift="row.drift"
      :count="history.buckets.length"
      :granularity="history.granularity"
      :when="row.when"
      :currency-code="currencyCode"
    />
    <div class="text-muted-foreground flex gap-4 pt-2 text-xs">
      <span class="hidden w-48 shrink-0 @xl/history:block">{{ $t('loans.detail.history.trends.ownScale') }}</span>
      <span class="flex flex-1 justify-between gap-2">
        <span>{{ axis.from }}</span>
        <span class="@xl/history:hidden">{{ $t('loans.detail.history.trends.ownScale') }}</span>
        <span>{{ axis.to }}</span>
      </span>
      <span class="hidden w-16 shrink-0 @xl/history:block" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useSplitHistoryLabels } from '../../../composables/use-split-history-labels';
import type { SplitHistory } from '../../../utils/split-history-buckets';
import { getSplitDrift, knownPoints } from '../../../utils/split-history-trends';
import HistoryTrendRow from './history-trend-row.vue';

const props = defineProps<{ history: SplitHistory; currencyCode: string }>();

const { t } = useI18n();
const { periodLabel } = useSplitHistoryLabels({ currencyCode: () => props.currencyCode });

const label = ({ index }: { index: number }) =>
  periodLabel({ start: props.history.buckets[index]!.start, granularity: props.history.granularity });

const parts = computed(() =>
  props.history.parts.flatMap((part) => {
    const points = knownPoints({ buckets: props.history.buckets, part });
    const drift = getSplitDrift({ buckets: props.history.buckets, part });
    return points.length && drift ? [{ part, points, drift, lastIndex: points.at(-1)!.index }] : [];
  }),
);

const headerIndex = computed(() => Math.max(...parts.value.map((row) => row.lastIndex)));

const header = computed(() => {
  if (!parts.value.length) return '';
  const period = label({ index: headerIndex.value });
  return props.history.granularity === 'month'
    ? t('loans.detail.history.trends.lastPayment', { period })
    : t('loans.detail.history.trends.avgPerMonth', { period });
});

const rows = computed(() =>
  parts.value.map((row) => ({
    ...row,
    when: row.lastIndex === headerIndex.value ? null : label({ index: row.lastIndex }),
  })),
);

const axis = computed(() => ({ from: label({ index: 0 }), to: label({ index: props.history.buckets.length - 1 }) }));
</script>
