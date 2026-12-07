<script lang="ts" setup>
import type { DashboardDensity } from '@/api/user-settings';
import { Button } from '@/components/lib/ui/button';
import { Label } from '@/components/lib/ui/label';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/lib/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/lib/ui/radio-group';
import { Separator } from '@/components/lib/ui/separator';
import { StatusBadge } from '@/components/lib/ui/status-badge';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { PlusIcon, RotateCcwIcon, SettingsIcon, Undo2Icon, XIcon } from '@lucide/vue';
import { computed, inject, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { DASHBOARD_LAYOUT_KEY } from '../composables/use-dashboard-layout';
import DashboardAddWidgetsDialog from './dashboard-add-widgets-dialog.vue';
import DashboardPlacementPreview from './dashboard-placement-preview.vue';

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
  {
    value: 'stack' as const,
    label: t('dashboard.editMode.layout.placementStack'),
    hint: t('dashboard.editMode.layout.placementStackHint'),
  },
  {
    value: 'free' as const,
    label: t('dashboard.editMode.layout.placementFree'),
    hint: t('dashboard.editMode.layout.placementFreeHint'),
  },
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
      <PopoverContent align="end" class="w-88 p-0">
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
            <RadioGroup
              :model-value="freePlacement ? 'free' : 'stack'"
              :aria-label="$t('dashboard.editMode.layout.whenMoving')"
              class="-mx-2 gap-0"
              @update:model-value="(value) => setFreePlacement({ freePlacement: value === 'free' })"
            >
              <Label
                v-for="item in placementItems"
                :key="item.value"
                :for="`dashboard-placement-${item.value}`"
                class="flex cursor-pointer items-center gap-3 p-2 font-normal"
              >
                <RadioGroupItem :id="`dashboard-placement-${item.value}`" :value="item.value" />
                <span class="grid min-w-0 flex-1 gap-0.5">
                  <span class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                    {{ item.label }}
                    <StatusBadge v-if="item.value === 'stack'" variant="info">
                      {{ $t('dashboard.editMode.layout.recommended') }}
                    </StatusBadge>
                  </span>
                  <span class="text-muted-foreground text-xs">{{ item.hint }}</span>
                </span>
                <DashboardPlacementPreview :mode="item.value" />
              </Label>
            </RadioGroup>
          </div>
        </div>

        <Separator />

        <div class="flex gap-2 p-4">
          <Button
            variant="secondary"
            size="xs"
            class="flex-1"
            :disabled="availableWidgets.length === 0"
            @click="openAddWidgets"
          >
            <PlusIcon class="size-4" />
            {{ $t('dashboard.editMode.addWidgets') }}
          </Button>
          <DesktopOnlyTooltip :content="$t('dashboard.editMode.layout.resetSizesHint')">
            <Button
              variant="outline"
              size="icon-sm"
              :aria-label="$t('dashboard.editMode.layout.resetSizes')"
              data-testid="dashboard-reset-sizes"
              @click="resetSizes"
            >
              <RotateCcwIcon class="size-4" />
            </Button>
          </DesktopOnlyTooltip>
        </div>
      </PopoverContent>
    </Popover>

    <DashboardAddWidgetsDialog v-model:open="isAddWidgetsOpen" />
  </div>
</template>
