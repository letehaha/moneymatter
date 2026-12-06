<script lang="ts" setup>
import type { DashboardDensity } from '@/api/user-settings';
import { Button } from '@/components/lib/ui/button';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/lib/ui/popover';
import { Separator } from '@/components/lib/ui/separator';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { PlusIcon, RotateCcwIcon, SettingsIcon, Undo2Icon, XIcon } from '@lucide/vue';
import { computed, inject, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { DASHBOARD_LAYOUT_KEY } from '../composables/use-dashboard-layout';
import DashboardAddWidgetsDialog from './dashboard-add-widgets-dialog.vue';

const {
  density,
  freePlacement,
  canUndo,
  availableWidgets,
  isReady,
  undo,
  clearUndo,
  setDensity,
  setFreePlacement,
  resetWidgetSizes,
} = inject(DASHBOARD_LAYOUT_KEY)!;

const { t } = useI18n();

const isOpen = ref(false);
const isAddWidgetsOpen = ref(false);

watch(isOpen, (open) => {
  if (open) trackAnalyticsEvent({ event: 'dashboard_edit_opened' });
});

const densityItems = computed(() => [
  { value: 'tight', label: t('dashboard.editMode.layout.densityTight') },
  { value: 'compact', label: t('dashboard.editMode.layout.densityCompact') },
  { value: 'standard', label: t('dashboard.editMode.layout.densityStandard') },
]);

const placementItems = computed(() => [
  { value: 'stack', label: t('dashboard.editMode.layout.placementStack') },
  { value: 'free', label: t('dashboard.editMode.layout.placementFree') },
]);

const openAddWidgets = () => {
  isOpen.value = false;
  isAddWidgetsOpen.value = true;
};

const resetSizes = () => {
  isOpen.value = false;
  void resetWidgetSizes();
};
</script>

<template>
  <div class="flex items-center gap-2">
    <div v-if="canUndo" class="flex items-center rounded-md border">
      <Button variant="ghost" size="xs" class="rounded-r-none" data-testid="dashboard-undo" @click="undo()">
        <Undo2Icon class="size-3.5" />
        {{ $t('common.actions.undo') }}
      </Button>
      <DesktopOnlyTooltip :content="$t('common.ui.close')">
        <Button
          variant="ghost"
          size="icon-sm"
          class="rounded-l-none border-l"
          :aria-label="$t('common.ui.close')"
          data-testid="dashboard-undo-dismiss"
          @click="clearUndo"
        >
          <XIcon class="size-3.5" />
        </Button>
      </DesktopOnlyTooltip>
    </div>

    <Popover v-model:open="isOpen">
      <PopoverTrigger as-child>
        <Button variant="outline" size="sm" :disabled="!isReady">
          <SettingsIcon class="size-3.5" />
          {{ $t('dashboard.editMode.customize') }}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" class="w-80 p-0">
        <div class="flex flex-col gap-4 p-4">
          <div class="flex flex-col gap-2">
            <span class="text-muted-foreground text-xs font-medium">{{ $t('dashboard.editMode.layout.density') }}</span>
            <PillTabs
              :model-value="density"
              :items="densityItems"
              size="sm"
              full-width
              @update:model-value="(value) => setDensity({ density: value as DashboardDensity })"
            />
          </div>

          <div class="flex flex-col gap-2">
            <span class="text-muted-foreground text-xs font-medium">
              {{ $t('dashboard.editMode.layout.whenMoving') }}
            </span>
            <PillTabs
              :model-value="freePlacement ? 'free' : 'stack'"
              :items="placementItems"
              size="sm"
              full-width
              @update:model-value="(value) => setFreePlacement({ freePlacement: value === 'free' })"
            />
          </div>
        </div>

        <Separator />

        <div class="flex flex-col p-2">
          <Button
            variant="ghost"
            size="sm"
            class="w-full justify-start px-2"
            :disabled="availableWidgets.length === 0"
            @click="openAddWidgets"
          >
            <PlusIcon class="text-muted-foreground size-4" />
            {{ $t('dashboard.editMode.addWidgets') }}
          </Button>
          <Button variant="ghost" size="sm" class="w-full justify-start px-2" @click="resetSizes">
            <RotateCcwIcon class="text-muted-foreground size-4" />
            {{ $t('dashboard.editMode.layout.resetSizes') }}
          </Button>
        </div>
      </PopoverContent>
    </Popover>

    <DashboardAddWidgetsDialog v-model:open="isAddWidgetsOpen" />
  </div>
</template>
