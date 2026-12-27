<script setup lang="ts">
import BrandLogo from '@/components/common/brand-logo.vue';
import LoanLogo from '@/components/common/loan-logo.vue';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { CALENDAR_EVENT_KINDS, type CalendarEvent } from '@bt/shared/types';
import { CircleAlertIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { EVENT_KIND_STYLE, EVENT_LANE_GAP, EVENT_LANE_HEIGHT, eventKey, eventName } from '../calendar-events';
import { type CalendarItem, sumItems } from '../calendar-items';
import { useItemLogo } from '../use-item-logo';

const MAX_CHIPS = 2;
const MAX_DOTS = 3;

const props = defineProps<{
  day: Date;
  dayKey: string;
  items: CalendarItem[];
  balance: number | null;
  currencyCode: string | null;
  baseCurrencyCode: string | null;
  isBalanceAlarming: boolean;
  isBalanceLoading: boolean;
  isItemsLoading: boolean;
  isOutsideMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  isSelected: boolean;
  compact: boolean;
  /** Events covering this day. */
  events: CalendarEvent[];
  /** Event bar lanes the grid draws over this cell's week row. */
  eventLanes: number;
  /** Events covering this day that got no bar. */
  hiddenEventCount: number;
  /** The grid has a tracker, so every cell keeps a strip slot and the rows stay aligned. */
  hasTrackerRow: boolean;
  isWeekStart: boolean;
  isWeekEnd: boolean;
}>();

const emit = defineEmits<{ select: [] }>();

const { t } = useI18n();
const { format } = useDateLocale();
const { formatWholeOrCompactAmount, formatSignedWholeOrCompactAmount } = useFormatCurrency();

const dayNumber = computed(() => format(props.day, 'd'));
const { getItemLogo, getItemLoan } = useItemLogo();
const visibleItems = computed(() =>
  props.items.slice(0, props.compact ? MAX_DOTS : MAX_CHIPS - (props.eventLanes >= MAX_CHIPS ? 1 : 0)),
);
const chips = computed(() =>
  props.compact
    ? []
    : visibleItems.value.map((item) => ({ item, logo: getItemLogo({ item }), loan: getItemLoan({ item }) })),
);
const hiddenCount = computed(() => props.items.length - visibleItems.value.length + props.hiddenEventCount);
const hasOverdue = computed(() => props.items.some((item) => item.overdueSince));

const net = computed(() =>
  props.items.length && props.currencyCode
    ? sumItems({ items: props.items, currencyCode: props.currencyCode, baseCurrencyCode: props.baseCurrencyCode }) ||
      null
    : null,
);
const formattedNet = computed(() =>
  net.value === null || !props.currencyCode || props.compact || props.isOutsideMonth || props.isItemsLoading
    ? null
    : formatSignedWholeOrCompactAmount({ amount: net.value, currencyCode: props.currencyCode }),
);
const formattedBalance = computed(() => {
  if (props.balance === null || !props.currencyCode || props.isBalanceLoading) return null;
  const amount = formatWholeOrCompactAmount({ amount: props.balance, currencyCode: props.currencyCode });
  return props.isFuture ? `≈ ${amount}` : amount;
});
const isBalanceNegative = computed(
  () => !props.isBalanceLoading && props.isBalanceAlarming && props.balance !== null && props.balance < 0,
);
// Compact cells show a balance only as the red day number of a negative one.
const isBalanceShown = computed(
  () => formattedBalance.value !== null && (props.compact ? isBalanceNegative.value : !props.isOutsideMonth),
);
const ariaLabel = computed(() =>
  [
    format(props.day, 'PPPP'),
    t('calendar.grid.itemsCount', { count: props.items.length }, props.items.length),
    hasOverdue.value && t('calendar.grid.hasOverdue'),
    ...props.events.map((event) => eventName({ event })),
    formattedNet.value && `${t('calendar.panel.dayTotal')}: ${formattedNet.value}`,
    isBalanceShown.value &&
      `${t(props.isFuture ? 'calendar.grid.expectedBalance' : 'calendar.grid.balance')}: ${formattedBalance.value}`,
  ]
    .filter(Boolean)
    .join(', '),
);

const eventDots = computed(() =>
  props.events
    .filter((event) => event.kind !== CALENDAR_EVENT_KINDS.tracker && event.startDate === props.dayKey)
    .map((event) => ({ key: eventKey({ event }), fill: EVENT_KIND_STYLE[event.kind].fill })),
);
const trackers = computed(() => props.events.filter((event) => event.kind === CALENDAR_EVENT_KINDS.tracker));
const stripClass = computed(() => {
  if (!trackers.value.length) return 'invisible';
  const startsHere = props.isWeekStart || trackers.value.some((event) => event.startDate === props.dayKey);
  const endsHere = props.isWeekEnd || trackers.value.some((event) => event.endDate === props.dayKey);
  return cn(EVENT_KIND_STYLE.tracker.fill, startsHere && 'ml-1 rounded-l-full', endsHere && 'mr-1 rounded-r-full');
});
const laneSpacerHeight = computed(
  () => `${props.eventLanes * (EVENT_LANE_HEIGHT + EVENT_LANE_GAP) - EVENT_LANE_GAP}px`,
);

const chipClass = ({ item }: { item: CalendarItem }) => {
  if (item.overdueSince) return 'border-destructive/30 bg-destructive/10 text-destructive-text';
  if (item.kind !== 'posted') return 'border-muted-foreground/40 text-foreground/80 border-dashed';
  if ((item.amount ?? 0) > 0) return 'bg-success/10 text-success-text';
  return 'bg-muted text-foreground';
};

const dotClass = ({ item }: { item: CalendarItem }) => {
  if (item.overdueSince) return 'bg-destructive';
  if (item.kind !== 'posted') return 'border-muted-foreground border';
  return (item.amount ?? 0) > 0 ? 'bg-app-income-color' : 'bg-muted-foreground';
};
</script>

<template>
  <Button
    v-if="compact"
    variant="ghost"
    :aria-pressed="isSelected"
    :aria-label="ariaLabel"
    :aria-current="isToday ? 'date' : undefined"
    :class="
      cn(
        'h-auto w-full flex-col gap-0.5 rounded-lg px-0 py-0.5 font-normal',
        isOutsideMonth && 'opacity-40',
        isSelected && 'hover:bg-transparent',
      )
    "
    @click="emit('select')"
  >
    <span
      :class="
        cn(
          'flex size-8 items-center justify-center rounded-full text-sm tabular-nums',
          isToday && !isSelected && 'text-primary-text font-semibold',
          isSelected && 'bg-primary text-primary-foreground font-semibold',
          isBalanceNegative && !isSelected && 'text-destructive-text',
        )
      "
    >
      {{ dayNumber }}
    </span>
    <span :class="cn('flex h-1.5 items-center gap-0.5', isItemsLoading && 'opacity-40')">
      <span v-for="item in visibleItems" :key="item.key" :class="cn('size-1.5 rounded-full', dotClass({ item }))" />
      <span v-for="dot in eventDots" :key="dot.key" :class="cn('size-1.5 rounded-full', dot.fill)" />
    </span>
    <span v-if="hasTrackerRow" aria-hidden="true" :class="cn('h-0.5 self-stretch', stripClass)" />
  </Button>

  <Button
    v-else
    variant="ghost"
    :disabled="isOutsideMonth"
    :aria-pressed="isSelected"
    :aria-label="ariaLabel"
    :aria-current="isToday ? 'date' : undefined"
    :class="
      cn(
        'h-full min-h-28 w-full flex-col items-stretch justify-start gap-1 rounded-none p-2 text-left font-normal whitespace-normal disabled:opacity-100',
        isOutsideMonth && 'bg-muted/40',
        isBalanceNegative && isFuture && 'bg-destructive/5 hover:bg-destructive/10',
        isSelected && 'bg-primary/5 hover:bg-primary/5 inset-ring-primary inset-ring-2',
      )
    "
    @click="emit('select')"
  >
    <span class="flex min-w-0 items-center justify-between gap-1">
      <span
        :class="
          cn(
            'flex size-6 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums',
            isToday && 'bg-primary text-primary-foreground',
            isOutsideMonth && !isToday && 'text-muted-foreground font-normal',
          )
        "
      >
        {{ dayNumber }}
      </span>
      <span
        v-if="formattedNet"
        :class="
          cn(
            'truncate text-xs font-semibold tabular-nums',
            net! > 0 ? 'text-app-income-color' : 'text-muted-foreground',
          )
        "
      >
        {{ formattedNet }}
      </span>
    </span>

    <span v-if="eventLanes" aria-hidden="true" class="shrink-0" :style="{ height: laneSpacerHeight }" />
    <template v-if="!isOutsideMonth">
      <span :class="cn('flex min-w-0 flex-col gap-1', isItemsLoading && 'opacity-40')">
        <span
          v-for="{ item, logo, loan } in chips"
          :key="item.key"
          :class="
            cn(
              'flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 text-xs font-medium',
              (logo || loan) && !item.overdueSince && 'pl-0.5',
              chipClass({ item }),
            )
          "
        >
          <CircleAlertIcon v-if="item.overdueSince" class="size-3 shrink-0" />
          <LoanLogo v-else-if="loan" :loan="loan" class="size-4 rounded-full" />
          <BrandLogo v-else-if="logo" v-bind="logo" class="size-4 shrink-0 rounded-full" />
          <span class="truncate">{{ item.name }}</span>
        </span>
        <span v-if="hiddenCount > 0" class="text-primary-text px-1.5 text-xs font-medium">
          {{ $t('calendar.grid.more', { count: hiddenCount }) }}
        </span>
      </span>

      <span v-if="isBalanceLoading" class="bg-muted mt-auto ml-auto h-3 w-14 animate-pulse rounded" />
      <span
        v-else-if="isBalanceShown"
        :class="
          cn(
            'mt-auto truncate text-right text-xs font-semibold tabular-nums',
            isBalanceNegative ? 'text-destructive-text' : 'text-muted-foreground',
          )
        "
      >
        {{ formattedBalance }}
      </span>
    </template>
  </Button>
</template>
