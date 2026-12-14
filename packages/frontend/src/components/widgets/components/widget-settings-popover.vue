<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <Button
        size="icon-sm"
        variant="ghost"
        :aria-label="$t('common.actions.settings')"
        :data-testid="testId"
        :disabled="disabled"
      >
        <SettingsIcon class="text-muted-foreground size-4" />
      </Button>
    </PopoverTrigger>
    <PopoverContent
      :class="cn('w-72 overflow-hidden p-0', contentClass)"
      align="end"
      :lock-side="lockSide"
      @open-auto-focus="(event: Event) => preventAutoFocus && event.preventDefault()"
    >
      <slot />
      <WidgetSettingsDashboardSection :with-separator="!!$slots.default" @done="isOpen = false" />
    </PopoverContent>
  </Popover>
</template>

<script lang="ts" setup>
import { Button } from '@/components/lib/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/lib/ui/popover';
import { cn } from '@/lib/utils';
import { SettingsIcon } from '@lucide/vue';
import { inject, onBeforeUnmount } from 'vue';

import { WIDGET_SETTINGS_REGISTRY, type WidgetSettingsRegistry } from '../dashboard-widget-context';
import WidgetSettingsDashboardSection from './widget-settings-dashboard-section.vue';

const props = defineProps<{
  testId?: string;
  contentClass?: string;
  disabled?: boolean;
  lockSide?: boolean;
  preventAutoFocus?: boolean;
  /** The wrapper's own gear, shown when the widget renders none. */
  fallback?: boolean;
}>();

const isOpen = defineModel<boolean>('open', { default: false });

if (!props.fallback) {
  const unregister = inject<WidgetSettingsRegistry | null>(WIDGET_SETTINGS_REGISTRY, null)?.register();
  onBeforeUnmount(() => unregister?.());
}
</script>
