<template>
  <template v-if="hasContent">
    <Separator v-if="withSeparator" />
    <div class="flex flex-col p-2">
      <div
        v-for="option in configOptions"
        :key="option.key"
        class="flex items-center justify-between gap-2 rounded-md px-2 py-2"
      >
        <span class="text-sm font-medium">{{ $t(option.label) }}</span>
        <PillTabs
          size="sm"
          :items="option.choices.map((choice) => ({ value: choice.value, label: $t(choice.label) }))"
          :model-value="String(widgetConfig?.config?.[option.key] ?? option.defaultValue ?? '')"
          @update:model-value="(value) => saveOption({ key: option.key, value })"
        />
      </div>

      <Button
        v-if="removeWidget"
        variant="ghost-destructive"
        size="sm"
        class="w-full justify-start px-2"
        :disabled="removeWidget.disabled"
        data-testid="widget-remove-btn"
        @click="remove"
      >
        <Trash2Icon class="size-4" />
        {{ $t('dashboard.editMode.removeWidget') }}
      </Button>
    </div>
  </template>
</template>

<script lang="ts" setup>
import { Button } from '@/components/lib/ui/button';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { Separator } from '@/components/lib/ui/separator';
import { Trash2Icon } from '@lucide/vue';
import { computed } from 'vue';

import { useDashboardWidgetContext } from '../dashboard-widget-context';

defineProps<{
  withSeparator: boolean;
}>();

const emit = defineEmits<{
  done: [];
}>();

const { widgetConfig, removeWidget, saveWidgetConfig, configOptions } = useDashboardWidgetContext();

const hasContent = computed(() => configOptions.value.length > 0 || !!removeWidget.value);

const saveOption = ({ key, value }: { key: string; value: string }) => {
  if (!widgetConfig?.value || !saveWidgetConfig) return;
  void saveWidgetConfig({ widgetId: widgetConfig.value.widgetId, config: { [key]: value } });
};

const remove = () => {
  emit('done');
  removeWidget.value?.remove();
};
</script>
