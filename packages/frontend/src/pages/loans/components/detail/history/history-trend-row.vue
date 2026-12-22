<template>
  <div class="flex flex-col gap-0.5 border-b py-3 @xl/history:flex-row @xl/history:items-center @xl/history:gap-4">
    <div class="flex flex-col gap-0.5 @xl/history:w-48 @xl/history:shrink-0">
      <div
        class="flex items-baseline justify-between gap-2 @xl/history:flex-col @xl/history:items-start @xl/history:gap-0.5"
      >
        <span class="text-muted-foreground flex items-center gap-2 text-sm">
          <span :class="cn('size-2 rounded-full', SPLIT_PART_COLORS[part].bg)" aria-hidden="true" />
          {{ partLabel({ part }) }}
        </span>
        <span class="flex items-baseline gap-1.5">
          <span class="text-lg font-semibold tabular-nums @xl/history:text-xl">{{ latest }}</span>
          <span v-if="when" class="text-muted-foreground text-xs">{{ when }}</span>
        </span>
      </div>
      <div class="text-muted-foreground flex justify-between gap-2 text-xs">
        <i18n-t v-if="drift.kind === 'change'" keypath="loans.detail.history.trends.since" tag="span">
          <template #change>
            <span :class="cn('font-semibold', driftClass({ drift, part }))">{{ changeText({ drift }) }}</span>
          </template>
          <template #period>{{ since({ date: drift.since }) }}</template>
        </i18n-t>
        <span v-else>{{ plainDrift }}</span>
        <span v-if="range" class="tabular-nums @xl/history:hidden">{{ range }}</span>
      </div>
    </div>

    <div ref="chartRef" class="mt-1 h-16 min-w-0 flex-1 @xl/history:mt-0">
      <svg
        v-if="line"
        :width="width"
        :height="CHART_HEIGHT"
        class="block overflow-visible"
        role="img"
        :aria-label="$t('loans.detail.history.trends.lineLabel', { part: partLabel({ part }) })"
      >
        <line
          x1="0"
          :y1="CHART_HEIGHT - 0.5"
          :x2="width"
          :y2="CHART_HEIGHT - 0.5"
          class="stroke-border"
          stroke-width="1"
        />
        <line
          v-for="(gap, index) in line.gaps"
          :key="`gap-${index}`"
          v-bind="gap"
          class="stroke-muted-foreground/60"
          stroke-width="1.5"
          stroke-dasharray="3 4"
        />
        <polyline
          v-for="(segment, index) in line.segments"
          :key="`segment-${index}`"
          :points="segment"
          fill="none"
          :class="SPLIT_PART_COLORS[part].stroke"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <circle
          :cx="line.last.x"
          :cy="line.last.y"
          r="4"
          :class="cn('fill-card', SPLIT_PART_COLORS[part].stroke)"
          stroke-width="2.5"
        />
      </svg>
    </div>

    <div
      class="text-muted-foreground hidden h-16 w-16 shrink-0 flex-col justify-between text-right text-xs tabular-nums @xl/history:flex"
    >
      <span>{{ range ? compactMoney({ amount: line!.max }) : '' }}</span>
      <span>{{ range ? compactMoney({ amount: line!.min }) : '' }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { cn } from '@/lib/utils';
import { useElementSize } from '@vueuse/core';
import { computed, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';

import { SPLIT_PART_COLORS, useSplitHistoryLabels } from '../../../composables/use-split-history-labels';
import type { SplitGranularity, SplitPart } from '../../../utils/split-history-buckets';
import { type SplitDrift, type SplitPoint, buildTrendLine } from '../../../utils/split-history-trends';

const CHART_HEIGHT = 64;

const props = defineProps<{
  part: SplitPart;
  points: SplitPoint[];
  drift: SplitDrift;
  count: number;
  granularity: SplitGranularity;
  /** The latest value's period, when it differs from the header's. */
  when: string | null;
  currencyCode: string;
}>();

const { t } = useI18n();
const { partLabel, money, compactMoney, changeText, driftClass, periodLabel } = useSplitHistoryLabels({
  currencyCode: () => props.currencyCode,
});

const chartRef = useTemplateRef<HTMLElement>('chartRef');
const { width } = useElementSize(chartRef);

const line = computed(() =>
  width.value > 0
    ? buildTrendLine({ points: props.points, count: props.count, width: width.value, height: CHART_HEIGHT })
    : null,
);

const latest = computed(() => money({ amount: props.points.at(-1)!.value }));

const range = computed(() =>
  line.value && line.value.max !== line.value.min
    ? `${compactMoney({ amount: line.value.min })} – ${compactMoney({ amount: line.value.max })}`
    : '',
);

const since = ({ date }: { date: Date }) => periodLabel({ start: date, granularity: props.granularity });

const plainDrift = computed(() => {
  const { drift } = props;
  if (drift.kind === 'single') return t('loans.detail.history.trends.onlyOne');
  if (drift.kind === 'constant') return t('loans.detail.history.trends.sameEveryMonth');
  if (drift.kind === 'same') return t('loans.detail.history.trends.sameAs', { period: since({ date: drift.since }) });
  return '';
});
</script>
