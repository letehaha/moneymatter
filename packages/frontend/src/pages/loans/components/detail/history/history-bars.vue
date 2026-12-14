<template>
  <div class="flex flex-col gap-3">
    <div class="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
      <span v-for="part in history.parts" :key="part" class="flex items-center gap-1.5">
        <span :class="cn('size-2 rounded-full', SPLIT_PART_COLORS[part].bg)" aria-hidden="true" />
        {{ partLabel({ part }) }}
      </span>
      <span v-if="hasNotSplit" class="flex items-center gap-1.5">
        <span :class="cn('size-2 rounded-full', NOT_SPLIT_CLASS)" aria-hidden="true" />
        {{ $t('loans.detail.overview.notSplitYet') }}
      </span>
    </div>

    <div
      class="focus-visible:ring-ring relative rounded-md outline-none focus-visible:ring-2"
      role="img"
      :aria-label="chartLabel"
      tabindex="0"
      @focus="activeIndex ??= history.buckets.length - 1"
      @blur="activeIndex = null"
      @keydown.left.prevent="moveActive({ by: -1 })"
      @keydown.right.prevent="moveActive({ by: 1 })"
      @mouseleave="activeIndex = null"
    >
      <div class="flex h-48 items-end gap-1 @lg/history:gap-2" aria-hidden="true">
        <div
          v-for="(bar, index) in bars"
          :key="bar.key"
          :class="
            cn(
              'flex h-full min-w-0 flex-1 flex-col items-center gap-1 transition-opacity',
              activeIndex !== null && activeIndex !== index && 'opacity-55',
            )
          "
          @mouseenter="activeIndex = index"
        >
          <span :class="cn('h-4 text-xs font-semibold whitespace-nowrap', bar.labelClass)">{{ bar.label }}</span>
          <div class="flex w-full max-w-10 flex-1 flex-col justify-end">
            <div v-if="bar.isEmpty" :class="cn('h-1 rounded-t-sm', NOT_SPLIT_CLASS)" />
            <div v-else class="flex flex-col overflow-hidden rounded-t" :style="{ height: bar.height }">
              <div
                v-for="segment in bar.segments"
                :key="segment.key"
                :class="segment.class"
                :style="{ flexGrow: segment.value, flexBasis: 0, minHeight: '2px' }"
              />
            </div>
          </div>
          <span class="text-muted-foreground h-4 text-xs whitespace-nowrap">
            <span class="@md/history:hidden">{{ bar.tickNarrow }}</span>
            <span class="hidden @md/history:inline">{{ bar.tick }}</span>
          </span>
        </div>
      </div>

      <div
        v-if="tooltip"
        class="bg-popover text-popover-foreground pointer-events-none absolute top-6 z-10 flex w-52 flex-col gap-1 rounded-lg border p-3 text-xs shadow-md"
        :style="tooltip.style"
      >
        <span class="text-muted-foreground">{{ tooltip.title }}</span>
        <span class="text-sm font-semibold tabular-nums">{{ tooltip.total }}</span>
        <span v-for="row in tooltip.rows" :key="row.key" class="flex items-center justify-between gap-2">
          <span class="text-muted-foreground flex items-center gap-1.5">
            <span :class="cn('size-1.5 rounded-full', row.dotClass)" aria-hidden="true" />
            {{ row.label }}
          </span>
          <span class="tabular-nums">{{ row.value }}</span>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { getQuarter } from 'date-fns';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  NOT_SPLIT_CLASS,
  SPLIT_PART_COLORS,
  useSplitHistoryLabels,
} from '../../../composables/use-split-history-labels';
import { type SplitHistory, type SplitPart, shownParts } from '../../../utils/split-history-buckets';

const MAX_TICKS = 12;
// Drawn top to bottom, so principal sits at the base of the bar.
const STACK_ORDER = ['notSplit', 'fees', 'interest', 'principal'] as const;
const TICK_FORMAT = { month: 'MMM', quarter: 'yyyy', year: 'yyyy' } as const;
const NARROW_TICK_FORMAT = { month: 'MMMMM', quarter: 'yy', year: 'yy' } as const;

const props = defineProps<{ history: SplitHistory; currencyCode: string; chartLabel: string }>();

const { t } = useI18n();
const { partLabel, money, signedCompactMoney, periodLabel } = useSplitHistoryLabels({
  currencyCode: () => props.currencyCode,
});
const { format } = useDateLocale();

const activeIndex = ref<number | null>(null);
const moveActive = ({ by }: { by: number }) => {
  const last = props.history.buckets.length - 1;
  activeIndex.value = Math.min(last, Math.max(0, (activeIndex.value ?? last) + by));
};

const hasNotSplit = computed(() => props.history.buckets.some((bucket) => bucket.notSplit > 0));

const segmentClass = ({ key }: { key: (typeof STACK_ORDER)[number] }) =>
  key === 'notSplit' ? NOT_SPLIT_CLASS : SPLIT_PART_COLORS[key].bg;

const bars = computed(() => {
  const { buckets, ceiling, granularity } = props.history;
  const tickStep = Math.ceil(buckets.length / MAX_TICKS);
  return buckets.map((bucket, index) => {
    const clipped = bucket.overflow > 0;
    const shown = shownParts({ bucket, ceiling });
    const shownTotal = clipped ? ceiling : bucket.total;
    // Quarter ticks name the year once, under its first quarter.
    const hasTick = granularity === 'quarter' ? getQuarter(bucket.start) === 1 || index === 0 : index % tickStep === 0;
    let label = '';
    let labelClass = 'text-muted-foreground';
    if (clipped) {
      label = signedCompactMoney({ amount: bucket.overflow });
      labelClass = 'text-foreground';
    } else if (granularity === 'month' && bucket.paymentsCount > 1) {
      label = `×${bucket.paymentsCount}`;
    } else if (bucket.rateChange) {
      label = t(
        bucket.rateChange.to > bucket.rateChange.from
          ? 'loans.detail.history.bars.rateUp'
          : 'loans.detail.history.bars.rateDown',
      );
      labelClass = 'text-warning-text';
    }
    return {
      key: bucket.start.getTime(),
      isEmpty: bucket.paymentsCount === 0,
      height: `max(2px, ${ceiling > 0 ? (Math.min(shownTotal, ceiling) / ceiling) * 100 : 0}%)`,
      segments: STACK_ORDER.filter((key) => shown[key] > 0).map((key) => ({
        key,
        value: shown[key],
        class: segmentClass({ key }),
      })),
      label,
      labelClass,
      tick: hasTick ? format(bucket.start, TICK_FORMAT[granularity]) : '',
      tickNarrow: hasTick ? format(bucket.start, NARROW_TICK_FORMAT[granularity]) : '',
    };
  });
});

const tooltip = computed(() => {
  if (activeIndex.value === null) return null;
  const index = activeIndex.value;
  const { buckets, granularity } = props.history;
  const bucket = buckets[index];
  if (!bucket) return null;
  const period = periodLabel({ start: bucket.start, granularity });
  const total = money({ amount: bucket.total });
  const parts: SplitPart[] = props.history.parts.filter((part) => bucket[part] > 0);
  const center = ((index + 0.5) / buckets.length) * 100;
  const flip = index >= buckets.length / 2;
  return {
    style: { left: `${center}%`, transform: flip ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' },
    title: t('loans.detail.history.tooltip.title', { period, count: bucket.paymentsCount }, bucket.paymentsCount),
    total: granularity === 'month' ? total : t('loans.detail.history.tooltip.perMonth', { amount: total }),
    rows: [
      ...parts.map((part) => ({
        key: part,
        label: partLabel({ part }),
        dotClass: SPLIT_PART_COLORS[part].bg,
        value: money({ amount: bucket[part] }),
      })),
      ...(bucket.notSplit > 0
        ? [
            {
              key: 'notSplit',
              label: t('loans.detail.overview.notSplitYet'),
              dotClass: NOT_SPLIT_CLASS,
              value: money({ amount: bucket.notSplit }),
            },
          ]
        : []),
    ],
  };
});
</script>
