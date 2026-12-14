<template>
  <Card
    :class="[
      cn('flex flex-col', $attrs.class as string),
      isDashboard ? 'h-full' : { 'max-h-87.5': !higher, 'max-h-181': higher },
    ]"
  >
    <CardHeader
      :class="cn(isDashboard && 'sm:py-3', isDraggable && 'widget-drag-handle cursor-grab active:cursor-grabbing')"
    >
      <slot name="header">
        <div class="grid grid-cols-[minmax(0,1fr)_max-content] items-center justify-between gap-1">
          <div class="flex min-w-0 items-center gap-2">
            <h3 class="min-w-0 font-semibold tracking-tight">
              <slot name="title" />
            </h3>
            <Loader2Icon v-if="isFetching" class="text-muted-foreground size-4 shrink-0 animate-spin" />
          </div>

          <div class="flex items-center gap-1">
            <slot name="action" />
            <WidgetSettingsPopover v-if="showFallbackSettings" fallback />
          </div>
        </div>
      </slot>
    </CardHeader>

    <CardContent :class="isDashboard ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'h-full overflow-y-auto'">
      <slot />
    </CardContent>
  </Card>
</template>

<script setup lang="ts">
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { cn } from '@/lib/utils';
import { Loader2Icon } from '@lucide/vue';
import { computed, inject, provide, ref } from 'vue';

import {
  useDashboardWidgetContext,
  WIDGET_SETTINGS_REGISTRY,
  type WidgetSettingsRegistry,
} from '../dashboard-widget-context';
import WidgetSettingsPopover from './widget-settings-popover.vue';

withDefaults(
  defineProps<{
    higher?: boolean;
    isFetching?: boolean;
  }>(),
  {
    isFetching: false,
  },
);

const isDashboard = inject<boolean>('dashboard-widget-stretch', false);
const { isDraggable } = useDashboardWidgetContext();

const settingsMenuCount = ref(0);
provide<WidgetSettingsRegistry>(WIDGET_SETTINGS_REGISTRY, {
  register: () => {
    settingsMenuCount.value++;
    return () => settingsMenuCount.value--;
  },
});

// Remove widget lives in the settings menu, so a dashboard widget without one gets this.
const showFallbackSettings = computed(() => isDashboard && settingsMenuCount.value === 0);
</script>
