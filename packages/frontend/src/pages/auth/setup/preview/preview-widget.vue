<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import PreviewAmount from './preview-amount.vue';

const props = defineProps<{
  widgetId: string;
  format: (params: { amount: number }) => string;
  /** Slice colours for the category and tag donuts. */
  categoryColors: string[];
  tagColors: string[];
}>();

const { n } = useI18n();

const percent = ({ value, signed = false }: { value: number; signed?: boolean }) =>
  n(value, { style: 'percent', maximumFractionDigits: 0, signDisplay: signed ? 'exceptZero' : 'auto' });

const RING = 2 * Math.PI * 15;
const FALLBACK_COLORS = ['var(--tile-purple)', 'var(--tile-blue)', 'var(--tile-orange)', 'var(--tile-green)'];
const SLICE_WEIGHTS = [38, 27, 21, 14, 10, 8];
const LEGEND_ROWS = 4;

// The category donut always shows four slices; a tag donut shows one per tag.
const slices = computed(() => {
  const isTags = props.widgetId === 'tag-analysis';
  const colors = (isTags ? props.tagColors : props.categoryColors).slice(0, SLICE_WEIGHTS.length);
  const palette = colors.length ? colors : FALLBACK_COLORS;
  const weights = SLICE_WEIGHTS.slice(0, isTags ? palette.length : LEGEND_ROWS);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let start = 0;
  return weights.map((weight, index) => {
    const share = weight / total;
    const slice = {
      color: palette[index % palette.length],
      share,
      dash: `${RING * share - 2} ${RING}`,
      offset: -RING * start,
    };
    start += share;
    return slice;
  });
});

const badge = 'rounded-full px-1.5 text-xs font-semibold';
const muted = 'bg-muted h-1.5 rounded-full';
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-1.5">
    <template v-if="widgetId === 'balance-trend'">
      <div class="flex items-center gap-2">
        <PreviewAmount :text="format({ amount: 24860 })" class="text-2xl font-extrabold" />
        <span :class="[badge, 'bg-success-text/15 text-success-text']">{{
          percent({ value: 0.042, signed: true })
        }}</span>
      </div>
      <svg viewBox="0 0 240 50" preserveAspectRatio="none" class="min-h-6 w-full flex-1" fill="none">
        <path d="M0 50 V38 L30 36 L60 39 L90 30 L120 32 L150 22 L180 25 L210 12 L240 6 V50 Z" class="fill-primary/15" />
        <path
          d="M0 38 L30 36 L60 39 L90 30 L120 32 L150 22 L180 25 L210 12 L240 6"
          class="stroke-primary"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </svg>
    </template>

    <template v-else-if="widgetId === 'subscriptions-overview'">
      <PreviewAmount :text="format({ amount: 48 })" class="text-[17px] font-bold" />
      <div
        v-for="(row, index) in [
          { tone: 'bg-tile-red', width: 'w-3/5', amount: 15 },
          { tone: 'bg-tile-green', width: 'w-2/5', amount: 11 },
          { tone: 'bg-tile-blue', width: 'w-1/2', amount: 22 },
        ]"
        :key="index"
        class="flex items-center gap-2"
      >
        <span :class="[row.tone, 'size-3 shrink-0 rounded']" />
        <span :class="[muted, row.width]" />
        <PreviewAmount :text="format({ amount: row.amount })" class="ml-auto text-xs font-semibold" />
      </div>
    </template>

    <template v-else-if="widgetId === 'spending-categories' || widgetId === 'tag-analysis'">
      <div class="mt-1 flex items-center gap-3">
        <svg viewBox="0 0 40 40" class="size-16 shrink-0 -rotate-90" fill="none">
          <circle
            v-for="(slice, index) in slices"
            :key="index"
            cx="20"
            cy="20"
            r="15"
            stroke-width="7"
            :style="{ stroke: slice.color }"
            :stroke-dasharray="slice.dash"
            :stroke-dashoffset="slice.offset"
          />
        </svg>
        <div class="flex min-w-0 flex-1 flex-col gap-1.5">
          <div v-for="(slice, index) in slices.slice(0, LEGEND_ROWS)" :key="index" class="flex items-center gap-1.5">
            <span class="size-2 shrink-0 rounded-full" :style="{ backgroundColor: slice.color }" />
            <span :class="[muted, 'flex-1']" />
            <span class="text-muted-foreground text-xs font-semibold">{{ percent({ value: slice.share }) }}</span>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="widgetId === 'cash-flow'">
      <PreviewAmount :text="`+${format({ amount: 840 })}`" class="text-app-income-color text-[17px] font-bold" />
      <div class="flex h-1.5 gap-0.5">
        <span class="bg-app-income-color w-4/5 rounded-l-full" />
        <span class="bg-app-expense-color flex-1 rounded-r-full" />
      </div>
      <svg viewBox="0 0 120 40" preserveAspectRatio="none" class="min-h-6 w-full flex-1" fill="none">
        <path d="M0 28 H120" class="stroke-muted-foreground/40" stroke-dasharray="2 2" />
        <rect x="6" y="14" width="13" height="14" rx="1.5" class="fill-app-income-color/80" />
        <rect x="26" y="12" width="13" height="16" rx="1.5" class="fill-app-income-color/80" />
        <rect x="46" y="28" width="13" height="7" rx="1.5" class="fill-app-expense-color/80" />
        <rect x="66" y="16" width="13" height="12" rx="1.5" class="fill-app-income-color/80" />
        <rect x="86" y="27" width="13" height="2" rx="1" class="fill-app-expense-color/80" />
        <rect x="104" y="4" width="13" height="24" rx="1.5" class="fill-app-income-color/80" />
        <path
          d="M12.5 13 L32.5 12 L52.5 33 L72.5 15 L92.5 28 L110.5 4"
          class="stroke-warning-text"
          stroke-width="1.5"
          stroke-dasharray="1 2.5"
          vector-effect="non-scaling-stroke"
        />
      </svg>
    </template>

    <template v-else-if="widgetId === 'spending-pace'">
      <div class="flex items-center gap-2">
        <PreviewAmount :text="format({ amount: 1380 })" class="text-[17px] font-bold" />
        <span :class="[badge, 'bg-success-text/15 text-success-text']">{{
          percent({ value: -0.09, signed: true })
        }}</span>
      </div>
      <svg viewBox="0 0 120 40" preserveAspectRatio="none" class="min-h-6 w-full flex-1" fill="none">
        <path
          d="M0 37 L20 34 L40 30 L55 20 L75 17 L95 8 L120 5"
          class="stroke-muted-foreground/50"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        />
        <path d="M0 38 L12 37 L28 35 L36 34 V40 H0 Z" class="fill-primary/20" />
        <path
          d="M0 38 L12 37 L28 35 L36 34"
          class="stroke-primary"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
        <path
          d="M36 34 L52 28 L62 21 L80 19 L98 12 L118 10"
          class="stroke-success-text"
          stroke-width="2"
          stroke-dasharray="1 3"
          vector-effect="non-scaling-stroke"
        />
        <circle cx="36" cy="34" r="2" class="fill-primary" />
        <circle cx="118" cy="10" r="2" class="fill-success-text" />
      </svg>
    </template>

    <template v-else-if="widgetId === 'budget' || widgetId === 'credit-utilization'">
      <div class="flex items-center gap-3">
        <svg viewBox="0 0 40 40" class="size-14 shrink-0" fill="none">
          <circle cx="20" cy="20" r="15" class="stroke-muted" stroke-width="5" />
          <circle
            cx="20"
            cy="20"
            r="15"
            class="stroke-success-text"
            stroke-width="5"
            stroke-linecap="round"
            :stroke-dasharray="`${RING * (widgetId === 'budget' ? 0.38 : 0.18)} ${RING}`"
            transform="rotate(-90 20 20)"
          />
          <text x="20" y="23.5" text-anchor="middle" class="fill-foreground text-[10px] font-bold">
            {{ percent({ value: widgetId === 'budget' ? 0.38 : 0.18 }) }}
          </text>
        </svg>
        <div class="flex min-w-0 flex-col">
          <PreviewAmount
            :text="format({ amount: widgetId === 'budget' ? 2790 : 4100 })"
            class="text-[17px] font-bold"
          />
          <span class="text-muted-foreground text-xs"
            >/ {{ format({ amount: widgetId === 'budget' ? 4500 : 5000 }) }}</span
          >
        </div>
      </div>
      <div
        v-for="(row, index) in [
          { share: 'w-1/4', tone: 'bg-success-text' },
          { share: 'w-3/5', tone: 'bg-warning-text' },
        ]"
        :key="index"
        class="bg-muted relative mt-1 h-1.5 rounded-full"
      >
        <span :class="[row.tone, row.share, 'absolute inset-y-0 left-0 rounded-full']" />
        <span class="bg-foreground absolute -inset-y-0.5 left-1/2 w-0.5 rounded-full" />
      </div>
    </template>

    <template v-else-if="widgetId === 'goals'">
      <PreviewAmount :text="format({ amount: 6200 })" class="text-[17px] font-bold" />
      <div
        v-for="(row, index) in [
          { tone: 'bg-tile-green', fill: 'w-3/5', share: 0.62 },
          { tone: 'bg-tile-blue', fill: 'w-1/4', share: 0.25 },
        ]"
        :key="index"
        class="mt-1 flex items-center gap-2"
      >
        <span :class="[row.tone, 'size-3 shrink-0 rounded']" />
        <span class="bg-muted relative h-1.5 flex-1 rounded-full">
          <span :class="[row.tone, row.fill, 'absolute inset-y-0 left-0 rounded-full']" />
        </span>
        <span class="text-muted-foreground text-xs font-semibold">{{ percent({ value: row.share }) }}</span>
      </div>
    </template>

    <template v-else-if="widgetId === 'net-worth'">
      <div class="flex items-center gap-2">
        <PreviewAmount :text="format({ amount: 48200 })" class="text-[17px] font-bold" />
        <span :class="[badge, 'bg-success-text/15 text-success-text']">{{
          percent({ value: 0.06, signed: true })
        }}</span>
      </div>
      <svg viewBox="0 0 120 40" preserveAspectRatio="none" class="min-h-6 w-full flex-1" fill="none">
        <path d="M0 40 V32 L20 30 L40 31 L60 22 L80 23 L100 12 L120 6 V40 Z" class="fill-success-text/15" />
        <path
          d="M0 32 L20 30 L40 31 L60 22 L80 23 L100 12 L120 6"
          class="stroke-success-text"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </svg>
    </template>

    <template v-else-if="widgetId === 'assets-liabilities'">
      <PreviewAmount :text="format({ amount: 61400 })" class="text-[17px] font-bold" />
      <div class="mt-1 flex h-2 shrink-0 gap-0.5">
        <span class="bg-tile-blue w-[40%] rounded-l-full" />
        <span class="bg-primary w-[30%]" />
        <span class="bg-muted-foreground/50 w-[16%]" />
        <span class="bg-tile-orange w-[8%]" />
        <span class="bg-success-text flex-1 rounded-r-full" />
      </div>
      <div class="flex h-2 shrink-0 gap-0.5">
        <span class="bg-app-expense-color w-[38%] rounded-l-full" />
        <span
          class="flex-1 rounded-r-full"
          style="
            background: repeating-linear-gradient(
              -45deg,
              var(--success-text) 0 3px,
              color-mix(in srgb, var(--success-text) 35%, transparent) 3px 6px
            );
          "
        />
      </div>
      <div class="mt-auto flex items-center gap-3">
        <span
          v-for="(row, index) in [
            { tone: 'bg-tile-blue', share: 0.48 },
            { tone: 'bg-primary', share: 0.36 },
            { tone: 'bg-tile-orange', share: 0.08 },
          ]"
          :key="index"
          class="text-muted-foreground flex items-center gap-1 text-xs font-semibold"
        >
          <span :class="[row.tone, 'size-2 rounded-full']" />
          {{ percent({ value: row.share }) }}
        </span>
      </div>
    </template>
  </div>
</template>
