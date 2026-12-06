<template>
  <div :class="cn('flex flex-col items-center justify-center gap-3 text-center', !isShort && 'min-h-[220px]')">
    <TriangleAlertIcon class="text-muted-foreground size-10" />
    <p class="text-muted-foreground text-sm">{{ message }}</p>
    <Button variant="outline" size="sm" @click="emit('retry')">
      {{ $t('common.actions.retry') }}
    </Button>
  </div>
</template>

<script lang="ts" setup>
import { Button } from '@/components/lib/ui/button';
import { cn } from '@/lib/utils';
import { TriangleAlertIcon } from '@lucide/vue';

import { useDashboardWidgetSize } from '../dashboard-widget-context';

defineProps<{
  message: string;
}>();

const { isShort } = useDashboardWidgetSize();

const emit = defineEmits<{
  retry: [];
}>();
</script>
