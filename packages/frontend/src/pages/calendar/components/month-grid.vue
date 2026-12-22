<script setup lang="ts">
import { toDayKey } from '@/common/utils/date';
import { Button } from '@/components/lib/ui/button';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { useElementSize, usePointerSwipe, useSwipe } from '@vueuse/core';
import { CALENDAR_EVENT_KINDS, type CalendarEvent } from '@bt/shared/types';
import { getDay, isSameMonth, parseISO } from 'date-fns';
import { chunk } from 'lodash-es';
import { computed, ref } from 'vue';

import {
  EVENT_BAR_TOP,
  EVENT_KIND_STYLE,
  EVENT_LANE_GAP,
  EVENT_LANE_HEIGHT,
  eventName,
  eventsOnDay,
  layoutWeekEvents,
} from '../calendar-events';
import type { CalendarItem } from '../calendar-items';
import DayCell from './day-cell.vue';
import EventGlyph from './event-glyph.vue';

const DAYS_IN_WEEK = 7;
const SWIPE_THRESHOLD = 10;
const PERIOD_SWIPE_THRESHOLD = 50;

const props = defineProps<{
  days: Date[];
  month: Date;
  itemsByDay: Map<string, CalendarItem[]>;
  events: CalendarEvent[];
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
const weekRows = computed(() =>
  chunk(
    cells.value.map((cell) => cell.dayKey),
    DAYS_IN_WEEK,
  ),
);
const weekLayouts = computed(() =>
  props.compact ? [] : weekRows.value.map((weekKeys) => layoutWeekEvents({ events: props.events, weekKeys })),
);
const bars = computed(() => weekLayouts.value.flatMap((week, row) => week.bars.map((bar) => ({ ...bar, row }))));
const NO_ITEMS: CalendarItem[] = [];
const NO_EVENTS: CalendarEvent[] = [];
// Built once per data change: a drag re-renders the grid every frame and must not hand each cell new arrays.
const eventsByDay = computed(
  () =>
    new Map(
      cells.value.map((cell) => [cell.dayKey, eventsOnDay({ events: props.events, dayKey: cell.dayKey })] as const),
    ),
);
const lanesByRow = computed(() =>
  weekRows.value.map((_, row) =>
    bars.value.reduce((lanes, bar) => (bar.row === row ? Math.max(lanes, bar.lane + 1) : lanes), 0),
  ),
);
const hasTrackers = computed(() => props.events.some((event) => event.kind === CALENDAR_EVENT_KINDS.tracker));
const barStyle = ({ bar }: { bar: (typeof bars.value)[number] }) => ({
  gridRow: bar.row + 1,
  gridColumn: `${bar.start + 1} / ${bar.end + 2}`,
  height: `${EVENT_LANE_HEIGHT}px`,
  marginTop: `${EVENT_BAR_TOP + bar.lane * (EVENT_LANE_HEIGHT + EVENT_LANE_GAP)}px`,
});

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
const panelRef = ref<HTMLElement | null>(null);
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

// A mouse swipe ends in a click on whatever it started on, which must neither select a day nor flip the view back.
// The latch clears once that click has run: a touch drag fires none, and a stale latch swallows the next tap.
let isSwiped = false;
const swallowSwipeClick = (event: MouseEvent) => {
  if (!isSwiped) return;
  isSwiped = false;
  event.stopPropagation();
};
const {
  isSwiping,
  direction: swipeDirection,
  distanceY,
} = usePointerSwipe(panelRef, {
  threshold: SWIPE_THRESHOLD,
  onSwipeStart: () => {
    isSwiped = false;
  },
  onSwipeEnd: (_event, direction) => {
    if (!props.compact) return;
    setTimeout(() => {
      isSwiped = false;
    });
    isSwiped = true;
    if (direction !== 'up' && direction !== 'down') return;
    weekOnly.value = direction === 'up';
  },
});
const toggleWeekOnly = () => {
  weekOnly.value = !weekOnly.value;
};
// A sideways swipe steps the period, so only a vertical one moves the panel.
const isDragging = computed(
  () => isSwiping.value && (swipeDirection.value === 'up' || swipeDirection.value === 'down'),
);

/** 0 is the week row, 1 the full month; follows the finger while dragging. */
const expansion = computed(() => {
  const settled = weekOnly.value ? 0 : 1;
  if (!isDragging.value || !collapseRange.value) return settled;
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
  props.compact && weekOnly.value && !isDragging.value && Math.floor(index / DAYS_IN_WEEK) !== selectedRow.value;
const motionClass = computed(() => !isDragging.value && 'duration-300 ease-out motion-reduce:transition-none');

// The grid keeps the week row's footprint and opens as a panel over what follows, so the page never re-lays out while it moves.
const weekdaysRef = ref<HTMLElement | null>(null);
const { height: weekdaysHeight } = useElementSize(weekdaysRef, undefined, { box: 'border-box' });
const { height: handleHeight } = useElementSize(handleRef, undefined, { box: 'border-box' });
const footprintStyle = computed(() =>
  isCollapsing.value ? { height: `${weekdaysHeight.value + rowHeight.value + handleHeight.value}px` } : undefined,
);
const isPanelRaised = computed(() => !weekOnly.value || isDragging.value);
</script>

<template>
  <div :class="cn('flex flex-col', compact && 'relative')" :style="footprintStyle">
    <!-- The whole panel is the drag target; touch-none! beats the pan-y that usePointerSwipe sets inline, so the page doesn't take the drag. -->
    <div
      ref="panelRef"
      :class="
        cn(
          'flex flex-1 flex-col',
          compact && 'bg-card touch-none! px-2 select-none',
          isCollapsing && 'absolute inset-x-0 top-0 z-10',
          isPanelRaised && compact && 'border-border rounded-b-xl border-b shadow-lg',
        )
      "
      @click.capture="swallowSwipeClick"
    >
      <div ref="weekdaysRef" :class="cn('grid grid-cols-7', !compact && 'border-border border-b')">
        <div
          v-for="(weekday, index) in weekdayLabels"
          :key="index"
          :class="
            cn(
              'text-foreground/80 flex items-center gap-1.5 text-sm font-semibold uppercase',
              compact ? 'justify-center py-0.5 text-xs' : 'px-2 py-2.5',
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
            :style="
              compact
                ? undefined
                : { gridRow: Math.floor(index / DAYS_IN_WEEK) + 1, gridColumn: (index % DAYS_IN_WEEK) + 1 }
            "
            :inert="isRowHidden({ index })"
          >
            <DayCell
              :day="cell.day"
              :day-key="cell.dayKey"
              :events="eventsByDay.get(cell.dayKey) ?? NO_EVENTS"
              :event-lanes="lanesByRow[Math.floor(index / DAYS_IN_WEEK)] ?? 0"
              :hidden-event-count="
                weekLayouts[Math.floor(index / DAYS_IN_WEEK)]?.hiddenCounts[index % DAYS_IN_WEEK] ?? 0
              "
              :has-tracker-row="compact && hasTrackers"
              :is-week-start="index % DAYS_IN_WEEK === 0"
              :is-week-end="index % DAYS_IN_WEEK === DAYS_IN_WEEK - 1"
              :items="itemsByDay.get(cell.dayKey) ?? NO_ITEMS"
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
          <div
            v-for="bar in bars"
            :key="`${bar.row}:${bar.lane}:${bar.start}`"
            aria-hidden="true"
            :class="
              cn(
                'bg-card pointer-events-none z-10 min-w-0 self-start overflow-hidden',
                bar.continuesBefore ? 'rounded-l-none' : 'ml-1 rounded-l-md',
                bar.continuesAfter ? 'rounded-r-none' : 'mr-1 rounded-r-md',
              )
            "
            :style="barStyle({ bar })"
          >
            <span
              :class="
                cn(
                  'flex h-full min-w-0 items-center gap-1 px-1.5 text-xs font-medium',
                  EVENT_KIND_STYLE[bar.events[0].kind].tint,
                )
              "
            >
              <EventGlyph v-if="bar.events.length === 1" :event="bar.events[0]" class="size-3.5" />
              <component
                :is="EVENT_KIND_STYLE.tracker.glyph"
                v-else
                :class="cn('size-3.5 shrink-0', EVENT_KIND_STYLE.tracker.icon)"
              />
              <span class="truncate">
                {{
                  bar.events.length === 1
                    ? eventName({ event: bar.events[0] })
                    : $t('calendar.grid.trackersCount', { count: bar.events.length }, bar.events.length)
                }}
              </span>
            </span>
          </div>
        </div>
      </div>

      <div v-if="compact" ref="handleRef" class="flex justify-center pb-1">
        <Button
          variant="ghost"
          size="sm"
          class="h-5 w-16"
          :aria-label="$t(weekOnly ? 'calendar.grid.showMonth' : 'calendar.grid.showWeek')"
          :aria-expanded="!weekOnly"
          @click="toggleWeekOnly"
        >
          <span class="bg-muted-foreground/40 h-1 w-9 rounded-full" aria-hidden="true" />
        </Button>
      </div>
    </div>
  </div>
</template>
