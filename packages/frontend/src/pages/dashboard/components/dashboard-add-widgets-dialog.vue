<script lang="ts" setup>
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { cn } from '@/lib/utils';
import { CheckIcon } from '@lucide/vue';
import { inject, ref, watch } from 'vue';

import { DASHBOARD_LAYOUT_KEY } from '../composables/use-dashboard-layout';

const isOpen = defineModel<boolean>('open', { required: true });

const { availableWidgets, addWidgets } = inject(DASHBOARD_LAYOUT_KEY)!;

const selectedIds = ref<string[]>([]);

watch(isOpen, (open) => {
  if (open) selectedIds.value = [];
});

const toggle = ({ widgetId }: { widgetId: string }) => {
  selectedIds.value = selectedIds.value.includes(widgetId)
    ? selectedIds.value.filter((id) => id !== widgetId)
    : [...selectedIds.value, widgetId];
};

const save = () => {
  void addWidgets({ widgetIds: selectedIds.value });
  isOpen.value = false;
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen" dialog-content-class="sm:max-w-2xl">
    <template #title>{{ $t('dashboard.addWidgetsDialog.title') }}</template>
    <template #description>{{ $t('dashboard.addWidgetsDialog.description') }}</template>

    <div v-if="availableWidgets.length" class="@container">
      <div class="grid grid-cols-1 gap-2 @md:grid-cols-2">
        <button
          v-for="widget in availableWidgets"
          :key="widget.id"
          type="button"
          :aria-pressed="selectedIds.includes(widget.id)"
          :data-testid="`add-widget-${widget.id}`"
          :class="
            cn(
              'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
              selectedIds.includes(widget.id) ? 'border-primary bg-primary/5' : 'hover:bg-hover',
            )
          "
          @click="toggle({ widgetId: widget.id })"
        >
          <span
            :class="
              cn(
                'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border',
                selectedIds.includes(widget.id) && 'border-primary bg-primary text-primary-foreground',
              )
            "
          >
            <CheckIcon v-if="selectedIds.includes(widget.id)" class="size-3" />
          </span>
          <span class="min-w-0">
            <span class="block text-sm font-medium">{{ $t(widget.name) }}</span>
            <span class="text-muted-foreground line-clamp-2 text-xs">{{ $t(widget.description) }}</span>
          </span>
        </button>
      </div>
    </div>
    <p v-else class="text-muted-foreground py-6 text-center text-sm">{{ $t('dashboard.addWidgetsDialog.allAdded') }}</p>

    <template #footer>
      <div class="grid w-full grid-cols-2 gap-2">
        <Button variant="outline" @click="isOpen = false">{{ $t('common.actions.cancel') }}</Button>
        <Button :disabled="selectedIds.length === 0" data-testid="add-widgets-save" @click="save">
          {{ $t('common.actions.save') }}
        </Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>
