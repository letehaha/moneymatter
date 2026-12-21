<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import DayHeader from '@/components/transactions-list/day-header.vue';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import type { CalendarEvent } from '@bt/shared/types';
import { PlusIcon } from '@lucide/vue';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { eventKey } from '../calendar-events';
import { type CalendarItem, type CalendarItemAction, sumItems } from '../calendar-items';
import EventRow from './event-row.vue';
import ItemRow from './item-row.vue';

const props = withDefaults(
  defineProps<{
    dayKey: string;
    todayKey: string;
    items: CalendarItem[];
    events?: CalendarEvent[];
    showBalance?: boolean;
    balance: number | null;
    currencyCode: string | null;
    baseCurrencyCode: string | null;
    isBalanceAlarming: boolean;
    isBalanceLoading: boolean;
    isItemsLoading: boolean;
    scopeLabel: string;
    showActions: boolean;
    /** Pins the day total and add button to the bottom of the scrolling panel. */
    stickyFooter?: boolean;
    pendingAction: { key: string; action: CalendarItemAction } | null;
    /** `feed` is one day in a list of days: a transactions-list day header, no balance card or footer. */
    variant?: 'panel' | 'feed';
  }>(),
  { events: () => [], showBalance: true, stickyFooter: false, variant: 'panel' },
);

const emit = defineEmits<{
  'select-item': [item: CalendarItem];
  'mark-paid': [item: CalendarItem];
  skip: [item: CalendarItem];
  link: [item: CalendarItem];
  add: [];
}>();

const SKELETON_ROWS = 2;

const { t } = useI18n();
const { format } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();

const date = computed(() => parseISO(props.dayKey));
const title = computed(() => format(date.value, 'EEEE, d MMMM'));
const isFuture = computed(() => props.dayKey > props.todayKey);
const isFeed = computed(() => props.variant === 'feed');

const subtitle = computed(() => {
  const offset = differenceInCalendarDays(parseISO(props.dayKey), parseISO(props.todayKey));
  const relative =
    offset === 0
      ? t('calendar.panel.today')
      : offset > 0
        ? t('calendar.panel.inDays', { count: offset }, offset)
        : t('calendar.panel.daysAgo', { count: -offset }, -offset);
  if (props.isItemsLoading) return relative;
  const itemCount = props.items.length + props.events.length;
  return `${relative} · ${t('calendar.grid.itemsCount', { count: itemCount }, itemCount)}`;
});

const formatAmount = ({ amount }: { amount: number }) =>
  props.currencyCode ? formatAmountByCurrencyCode({ amount, currencyCode: props.currencyCode }) : null;

const formattedBalance = computed(() => {
  if (props.balance === null) return null;
  const amount = formatAmount({ amount: props.balance });
  return amount && isFuture.value ? `≈ ${amount}` : amount;
});
const isBalanceNegative = computed(
  () => !props.isBalanceLoading && props.isBalanceAlarming && props.balance !== null && props.balance < 0,
);

const dayTotal = computed(() =>
  props.currencyCode
    ? sumItems({ items: props.items, currencyCode: props.currencyCode, baseCurrencyCode: props.baseCurrencyCode })
    : null,
);
</script>

<template>
  <div class="flex flex-col gap-3">
    <DayHeader
      v-if="isFeed"
      :date="date"
      :total="isItemsLoading ? undefined : (dayTotal ?? undefined)"
      :currency-code="currencyCode ?? undefined"
      class="top-[calc(var(--header-height)+var(--feed-sticky-offset,0px))] -mx-2"
    />
    <div v-else class="min-w-0">
      <h2 class="truncate font-semibold first-letter:uppercase">{{ title }}</h2>
      <p class="text-muted-foreground text-xs">{{ subtitle }}</p>
    </div>

    <div
      v-if="!isFeed && showBalance"
      :class="
        cn(
          'flex min-w-0 flex-col gap-0.5 rounded-xl border px-4 py-3',
          isBalanceNegative ? 'border-destructive/40 bg-destructive/10' : 'border-border bg-muted/40',
        )
      "
    >
      <p class="text-muted-foreground truncate text-xs font-medium">
        {{
          $t(isFuture ? 'calendar.panel.expectedBalance' : 'calendar.panel.balanceAtEndOfDay', { scope: scopeLabel })
        }}
      </p>
      <span v-if="isBalanceLoading" class="bg-muted my-1 h-6 w-32 animate-pulse rounded" />
      <p v-else :class="cn('text-2xl font-bold tabular-nums', isBalanceNegative && 'text-destructive-text')">
        {{ formattedBalance ?? '—' }}
      </p>
    </div>

    <div v-if="events.length" class="-mx-2 flex flex-col gap-0.5">
      <EventRow v-for="event in events" :key="eventKey({ event })" :event="event" />
    </div>

    <div v-if="isItemsLoading" class="flex flex-col gap-2">
      <div v-for="index in SKELETON_ROWS" :key="index" class="flex items-center gap-2 py-1.5">
        <span class="bg-muted size-6 shrink-0 animate-pulse rounded-full" />
        <span class="bg-muted h-4 flex-1 animate-pulse rounded" />
        <span class="bg-muted h-4 w-16 animate-pulse rounded" />
      </div>
    </div>

    <p
      v-else-if="items.length === 0 && !events.length"
      class="text-muted-foreground rounded-xl border border-dashed px-3 py-6 text-center text-sm"
    >
      {{ $t('calendar.panel.empty') }}
    </p>

    <div v-else class="-mx-2 flex flex-col gap-0.5">
      <ItemRow
        v-for="item in items"
        :key="item.key"
        :item="item"
        :show-actions="showActions"
        :pending-action="pendingAction"
        @select="emit('select-item', item)"
        @mark-paid="emit('mark-paid', item)"
        @skip="emit('skip', item)"
        @link="emit('link', item)"
      />
    </div>

    <div
      v-if="!isFeed"
      :class="cn('flex flex-col gap-3', stickyFooter && 'bg-card sticky -bottom-4 z-10 -mx-4 -mb-4 px-4 pt-1 pb-4')"
    >
      <div
        v-if="!isItemsLoading && items.length && dayTotal !== null"
        class="border-border flex items-baseline justify-between gap-3 border-t pt-3 text-sm"
      >
        <span class="text-muted-foreground">{{ $t('calendar.panel.dayTotal') }}</span>
        <span
          :class="
            cn(
              'font-semibold tabular-nums',
              dayTotal > 0 ? 'text-app-income-color' : dayTotal < 0 && 'text-app-expense-color',
            )
          "
        >
          {{ formatAmount({ amount: dayTotal }) }}
        </span>
      </div>

      <Button variant="secondary" class="w-full" @click="emit('add')">
        <PlusIcon class="size-4" />
        {{ $t('calendar.panel.addTransaction') }}
      </Button>
    </div>
  </div>
</template>
