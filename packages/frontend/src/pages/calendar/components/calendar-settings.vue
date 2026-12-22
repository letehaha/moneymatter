<script setup lang="ts">
import ResponsivePopover from '@/components/common/responsive-popover.vue';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { Switch } from '@/components/lib/ui/switch';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { cn } from '@/lib/utils';
import { CALENDAR_EVENT_KINDS, type CalendarLayer } from '@bt/shared/types';
import {
  CalendarClockIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDollarSignIcon,
  RepeatIcon,
  SettingsIcon,
  TrendingUpIcon,
} from '@lucide/vue';
import type { Component } from 'vue';

import { EVENT_KIND_STYLE } from '../calendar-events';
import { useCalendarLayers } from '../use-calendar-layers';

interface LayerRow {
  layer: CalendarLayer;
  icon: Component;
  tint: string;
  iconClass: string;
  hasHint?: boolean;
}

const NEUTRAL = { tint: 'bg-muted', iconClass: 'text-muted-foreground' };
const eventRow = ({ layer, kind }: { layer: CalendarLayer; kind: keyof typeof EVENT_KIND_STYLE }): LayerRow => ({
  layer,
  icon: EVENT_KIND_STYLE[kind].glyph,
  tint: EVENT_KIND_STYLE[kind].tint,
  iconClass: EVENT_KIND_STYLE[kind].icon,
});

const SECTIONS: { titleKey: string; rows: LayerRow[] }[] = [
  {
    titleKey: 'calendar.settings.money',
    rows: [
      { layer: 'pastTransactions', icon: CircleCheckIcon, ...NEUTRAL },
      { layer: 'recurringPayments', icon: RepeatIcon, ...NEUTRAL },
      { layer: 'plannedPayments', icon: CalendarClockIcon, ...NEUTRAL },
      { layer: 'expectedBalance', icon: TrendingUpIcon, ...NEUTRAL, hasHint: true },
      {
        layer: 'lowBalanceWarnings',
        icon: CircleAlertIcon,
        tint: 'bg-destructive/10',
        iconClass: 'text-destructive-text',
      },
    ],
  },
  {
    titleKey: 'calendar.settings.events',
    rows: [
      eventRow({ layer: 'goalDeadlines', kind: CALENDAR_EVENT_KINDS.goalDeadline }),
      { ...eventRow({ layer: 'trackers', kind: CALENDAR_EVENT_KINDS.tracker }), hasHint: true },
      { ...eventRow({ layer: 'reminders', kind: CALENDAR_EVENT_KINDS.reminder }), hasHint: true },
    ],
  },
];

defineProps<{ compact?: boolean }>();

const { layers, setLayer } = useCalendarLayers();
</script>

<template>
  <DesktopOnlyTooltip :content="$t('calendar.settings.title')">
    <span class="inline-flex shrink-0">
      <ResponsivePopover :title="$t('calendar.settings.title')" align="end" content-class="w-80 p-2">
        <template #trigger>
          <Button variant="outline" :size="compact ? 'icon-sm' : 'icon'" :aria-label="$t('calendar.settings.title')">
            <SettingsIcon class="size-4" />
          </Button>
        </template>

        <ScrollArea class="max-h-[70dvh]" viewport-class="max-h-[70dvh]">
          <div class="flex flex-col">
            <section v-for="section in SECTIONS" :key="section.titleKey" class="flex flex-col">
              <h3 class="text-muted-foreground px-2 pt-2 pb-1 text-xs font-semibold tracking-wide uppercase">
                {{ $t(section.titleKey) }}
              </h3>
              <label
                v-for="row in section.rows"
                :key="row.layer"
                class="hover:bg-hover flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5"
              >
                <span :class="cn('flex size-7 shrink-0 items-center justify-center rounded-md', row.tint)">
                  <component :is="row.icon" :class="cn('size-4', row.iconClass)" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm font-medium">{{ $t(`calendar.settings.layers.${row.layer}.label`) }}</span>
                  <span v-if="row.hasHint" class="text-muted-foreground text-xs">
                    {{ $t(`calendar.settings.layers.${row.layer}.hint`) }}
                  </span>
                </span>
                <Switch
                  :model-value="layers[row.layer]"
                  @update:model-value="(isShown) => setLayer({ layer: row.layer, isShown: !!isShown })"
                />
              </label>
              <div
                v-if="section.titleKey === 'calendar.settings.events'"
                class="flex min-h-11 items-center gap-3 rounded-md px-2 py-1.5"
              >
                <span class="bg-muted flex size-7 shrink-0 items-center justify-center rounded-md">
                  <CircleDollarSignIcon class="text-muted-foreground size-4" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-muted-foreground text-sm font-medium">{{
                    $t('calendar.settings.dividends.label')
                  }}</span>
                  <span class="text-muted-foreground text-xs">{{ $t('calendar.settings.dividends.hint') }}</span>
                </span>
                <span class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-semibold">
                  {{ $t('calendar.settings.dividends.soon') }}
                </span>
              </div>
            </section>
            <p class="text-muted-foreground border-border mx-2 mt-2 border-t pt-2 text-xs">
              {{ $t('calendar.settings.savedNote') }}
            </p>
          </div>
        </ScrollArea>
      </ResponsivePopover>
    </span>
  </DesktopOnlyTooltip>
</template>
