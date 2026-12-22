<script setup lang="ts">
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { CALENDAR_EVENT_KINDS, type CalendarEvent } from '@bt/shared/types';
import { ChevronRightIcon } from '@lucide/vue';
import { parseISO } from 'date-fns';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { EVENT_KIND_STYLE, eventName } from '../calendar-events';
import EventGlyph from './event-glyph.vue';

const props = defineProps<{ event: CalendarEvent }>();

const { t } = useI18n();
const { format } = useDateLocale();

const to = computed(() => {
  const { event } = props;
  if (event.kind === CALENDAR_EVENT_KINDS.goalDeadline) {
    return { name: ROUTES_NAMES.goalDetails, params: { goalId: event.goalId } };
  }
  if (event.kind === CALENDAR_EVENT_KINDS.tracker) {
    return { name: ROUTES_NAMES.plannedTrackerDetails, params: { id: event.trackerId } };
  }
  return { name: ROUTES_NAMES.settingsTags };
});

const caption = computed(() => {
  const { event } = props;
  if (event.kind === CALENDAR_EVENT_KINDS.goalDeadline) {
    return event.percent === null
      ? t('calendar.events.goalDeadline')
      : t('calendar.events.goalDeadlineProgress', { percent: event.percent });
  }
  if (event.kind === CALENDAR_EVENT_KINDS.tracker) {
    const range = `${format(parseISO(event.startDate), 'd MMM')} – ${format(parseISO(event.endDate), 'd MMM')}`;
    return t('calendar.events.tracker', { range });
  }
  return t(`calendar.events.reminder.${event.frequency}`);
});
</script>

<template>
  <RouterLink :to="to" class="hover:bg-hover flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 transition-colors">
    <span :class="cn('flex size-8 shrink-0 items-center justify-center rounded-lg', EVENT_KIND_STYLE[event.kind].tint)">
      <EventGlyph :event="event" class="size-5" />
    </span>
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="truncate">{{ eventName({ event }) }}</span>
      <span class="text-muted-foreground truncate text-sm">{{ caption }}</span>
    </span>
    <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" />
  </RouterLink>
</template>
