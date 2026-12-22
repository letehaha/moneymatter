<template>
  <WidgetSettingsPopover>
    <div class="flex flex-col">
      <header class="border-b px-3 py-2 text-sm font-medium">
        {{ $t('dashboard.widgets.netWorth.settings.title') }}
      </header>

      <div class="flex flex-col p-2">
        <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
          <span class="text-sm font-medium">{{ $t('dashboard.widgets.netWorth.settings.loans') }}</span>
          <Switch
            :model-value="settings.includeLoans"
            :disabled="isUpdating"
            @update:model-value="(value: boolean) => emit('save', { patch: { includeLoans: value } })"
          />
        </div>

        <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
          <span class="text-sm font-medium">{{ $t('dashboard.widgets.netWorth.settings.vehicles') }}</span>
          <Switch
            :model-value="settings.includeVehicles"
            :disabled="isUpdating"
            @update:model-value="(value: boolean) => emit('save', { patch: { includeVehicles: value } })"
          />
        </div>

        <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
          <span class="text-sm font-medium">{{ $t('dashboard.widgets.netWorth.settings.ventures') }}</span>
          <Switch
            :model-value="settings.includeVentures"
            :disabled="isUpdating"
            @update:model-value="(value: boolean) => emit('save', { patch: { includeVentures: value } })"
          />
        </div>

        <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
          <span class="text-sm font-medium">{{ $t('dashboard.widgets.netWorth.settings.realAssets') }}</span>
          <Switch
            :model-value="settings.includeRealAssets"
            :disabled="isUpdating"
            @update:model-value="(value: boolean) => emit('save', { patch: { includeRealAssets: value } })"
          />
        </div>
      </div>
    </div>
  </WidgetSettingsPopover>
</template>

<script lang="ts" setup>
import WidgetSettingsPopover from '@/components/widgets/components/widget-settings-popover.vue';
import { Switch } from '@/components/lib/ui/switch';

import type { NetWorthIncludeSettings } from './helpers';

defineProps<{
  settings: NetWorthIncludeSettings;
  isUpdating: boolean;
}>();

const emit = defineEmits<{
  save: [payload: { patch: Partial<NetWorthIncludeSettings> }];
}>();
</script>
