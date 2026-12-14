<template>
  <Card class="@container flex h-full flex-col">
    <CardHeader class="sm:py-3">
      <div class="flex items-center justify-between gap-1">
        <div class="bg-muted h-5 w-32 animate-pulse rounded" />
      </div>
    </CardHeader>

    <CardContent class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <component :is="skeleton" v-if="skeleton" />
    </CardContent>
  </Card>
</template>

<script lang="ts" setup>
import type { DashboardWidgetConfig } from '@/api/user-settings';
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { computed, inject, type Ref } from 'vue';

import { WIDGET_REGISTRY } from '../widget-registry';

const widgetConfig = inject<Ref<DashboardWidgetConfig> | null>('dashboard-widget-config', null);
const skeleton = computed(() => (widgetConfig?.value ? WIDGET_REGISTRY[widgetConfig.value.widgetId]?.skeleton : null));
</script>
