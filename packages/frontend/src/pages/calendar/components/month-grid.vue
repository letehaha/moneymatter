<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { useElementSize, usePointerSwipe, useSwipe } from '@vueuse/core';
import { getDay, isSameMonth, parseISO } from 'date-fns';
import { computed, ref } from 'vue';

import { type CalendarItem, toDayKey } from '../calendar-items';
import DayCell from './day-cell.vue';

const DAYS_IN_WEEK = 7;
const SWIPE_THRESHOLD = 10;
const PERIOD_SWIPE_THRESHOLD = 50;

const props = defineProps<{
  days: Date[];
  month: Date;
  itemsByDay: Map<string, CalendarItem[]>;
  balanceByDay: Map<string, number>;
  currencyCode: string | null;
  baseCurrencyCode: string | null;
  isBalanceAlarming: boolean;
  isBalanceLoading: boolean;
  isItemsLoading: boolean;
  selectedDayKey: string;
  todayKey: string;
  /** Dense cells, plus a handle that collapses the grid to the selected day's week, by tap or drag. */
  compact: boolean;
}>();

const emit = defineEmits<{ select: [dayKey: string]; step: [step: 1 | -1] }>();

/** Collapsed to the week row that holds the selected day. */
const weekOnly = defineModel<boolean>('weekOnly', { default: false });

const { format } = useDateLocale();

const todayWeekday = computed(() =>
  props.days.some((day) => toDayKey({ date: day }) === props.todayKey) ? getDay(parseISO(props.todayKey)) : null,
);

const weekdayLabels = computed(() =>
  props.days.slice(0, DAYS_IN_WEEK).map((day) => ({
    label: format(day, props.compact ? 'EEEEE' : 'EEE'),
    isToday: getDay(day) === todayWeekday.value,
  })),
);

const cells = computed(() =>
  props.days.map((day) => {
    const dayKey = toDayKey({ date: day });
    return { day, dayKey, isOutsideMonth: !isSameMonth(day, props.month) };
  }),
);
const selectedRow = computed(() =>
  Math.floor(
    Math.max(
      cells.value.findIndex((cell) => cell.dayKey === props.selectedDayKey),
      0,
    ) / DAYS_IN_WEEK,
  ),
);

const gridRef = ref<HTMLElement | null>(null);
const handleRef = ref<HTMLElement | null>(null);
const viewportRef = ref<HTMLElement | null>(null);

useSwipe(viewportRef, {
  threshold: PERIOD_SWIPE_THRESHOLD,
  onSwipeEnd: (_event, direction) => {
    if (!props.compact) return;
    if (direction === 'left') emit('step', 1);
    else if (direction === 'right') emit('step', -1);
  },
});
const { height: monthHeight } = useElementSize(gridRef);
const rowHeight = computed(() => monthHeight.value / (cells.value.length / DAYS_IN_WEEK));
const collapseRange = computed(() => monthHeight.value - rowHeight.value);

// A swipe ends in a click on the handle button, which must not flip the view back.
// The latch clears once that click has run: a touch drag fires none, and a stale latch swallows a keyboard toggle.
let isSwiped = false;
const { isSwiping, distanceY } = usePointerSwipe(handleRef, {
  threshold: SWIPE_THRESHOLD,
  onSwipeStart: () => {
    isSwiped = false;
  },
  onSwipeEnd: (_event, direction) => {
    setTimeout(() => {
      isSwiped = false;
    });
    if (direction !== 'up' && direction !== 'down') return;
    isSwiped = true;
    weekOnly.value = direction === 'up';
  },
});
const toggleWeekOnly = () => {
  if (!isSwiped) weekOnly.value = !weekOnly.value;
  isSwiped = false;
};

/** 0 is the week row, 1 the full month; follows the finger while dragging. */
const expansion = computed(() => {
  const settled = weekOnly.value ? 0 : 1;
  if (!isSwiping.value || !collapseRange.value) return settled;
  return Math.min(Math.max(settled - distanceY.value / collapseRange.value, 0), 1);
});
const isCollapsing = computed(() => props.compact && monthHeight.value > 0);
const viewportStyle = computed(() =>
  isCollapsing.value ? { height: `${rowHeight.value + collapseRange.value * expansion.value}px` } : undefined,
);
const gridStyle = computed(() =>
  isCollapsing.value
    ? { transform: `translateY(-${selectedRow.value * rowHeight.value * (1 - expansion.value)}px)` }
    : undefined,
);
const isRowHidden = ({ index }: { index: number }) =>
  props.compact && weekOnly.value && !isSwiping.value && Math.floor(index / DAYS_IN_WEEK) !== selectedRow.value;
const motionClass = computed(() => !isSwiping.value && 'duration-300 ease-out motion-reduce:transition-none');
</script>

<template>
  <div :class="cn('flex flex-col', compact && 'px-2 pb-2')">
    <div :class="cn('grid grid-cols-7', !compact && 'border-border border-b')">
      <div
        v-for="(weekday, index) in weekdayLabels"
        :key="index"
        :class="
          cn(
            'text-foreground/80 flex items-center gap-1.5 py-2.5 text-sm font-semibold uppercase',
            compact ? 'justify-center' : 'px-2',
            weekday.isToday && 'text-primary-text',
          )
        "
      >
        {{ weekday.label }}
        <span v-if="weekday.isToday && !compact" class="bg-primary size-1.5 rounded-full" aria-hidden="true" />
      </div>
    </div>

    <div
      :class="cn('flex flex-col', compact ? ['overflow-hidden transition-[height]', motionClass] : 'flex-1')"
      ref="viewportRef"
      :style="viewportStyle"
    >
      <div
        ref="gridRef"
        :class="
          cn(
            'grid auto-rows-fr grid-cols-7',
            compact ? ['shrink-0 transition-transform', motionClass] : 'flex-1',
            !compact && 'bg-border gap-px',
          )
        "
        :style="gridStyle"
      >
        <div
          v-for="(cell, index) in cells"
          :key="cell.dayKey"
          :class="cn(!compact && 'bg-card')"
          :inert="isRowHidden({ index })"
        >
          <DayCell
            :day="cell.day"
            :items="itemsByDay.get(cell.dayKey) ?? []"
            :balance="balanceByDay.get(cell.dayKey) ?? null"
            :currency-code="currencyCode"
            :base-currency-code="baseCurrencyCode"
            :is-balance-alarming="isBalanceAlarming"
            :is-balance-loading="isBalanceLoading"
            :is-items-loading="isItemsLoading"
            :is-outside-month="cell.isOutsideMonth"
            :is-today="cell.dayKey === todayKey"
            :is-future="cell.dayKey > todayKey"
            :is-selected="cell.dayKey === selectedDayKey"
            :compact="compact"
            @select="emit('select', cell.dayKey)"
          />
        </div>
      </div>
    </div>

    <div v-if="compact" ref="handleRef" class="flex touch-none! justify-center pt-1 select-none">
      <Button
        variant="ghost"
        size="sm"
        class="h-6 w-16"
        :aria-label="$t(weekOnly ? 'calendar.grid.showMonth' : 'calendar.grid.showWeek')"
        :aria-expanded="!weekOnly"
        @click="toggleWeekOnly"
      >
        <span class="bg-muted-foreground/40 h-1 w-9 rounded-full" aria-hidden="true" />
      </Button>
    </div>
  </div>
</template>
