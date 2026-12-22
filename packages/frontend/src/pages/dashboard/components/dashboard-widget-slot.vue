<script lang="ts">
import type { Component } from 'vue';

// Shared across mounts: a resolved async component renders synchronously, so returning to the dashboard has no blank frame.
const asyncComponents = new Map<string, Component>();
</script>

<script lang="ts" setup>
import type { DashboardWidgetConfig } from '@/api/user-settings';
import WidgetSkeleton from '@/components/widgets/components/widget-skeleton.vue';
import type { DashboardRemoveWidget, DashboardWidgetSize } from '@/components/widgets/dashboard-widget-context';
import { WIDGET_REGISTRY } from '@/components/widgets/widget-registry';
import { cn } from '@/lib/utils';
import { computed, defineAsyncComponent, provide, toRef, type Ref } from 'vue';

import type { Period } from '../types';
import type { LiveResizeRect } from '../composables/use-widget-resize';
import type { ResizeEdge } from '../utils/place-widgets';

const props = defineProps<{
  widgetConfig: DashboardWidgetConfig;
  canRemove: boolean;
  currentPeriod: Period;
  /** Drag by the header and resize from the edges; off on narrow and touch layouts. */
  editable?: boolean;
  liveRect?: LiveResizeRect | null;
  /** One widget per row at its natural height, so it never needs a compact layout. */
  stacked?: boolean;
}>();

const emit = defineEmits<{
  remove: [id: string];
  'resize-start': [payload: { edge: ResizeEdge; event: PointerEvent }];
}>();

provide('dashboard-widget-stretch', true);
provide('dashboard-widget-config', toRef(props, 'widgetConfig'));
provide('dashboard-widget-draggable', toRef(props, 'editable'));
provide<Ref<DashboardWidgetSize | null>>(
  'dashboard-widget-size',
  computed(() => {
    const { w, h } = props.widgetConfig;
    return props.stacked || w === undefined || h === undefined ? null : { w, h };
  }),
);
provide(
  'dashboard-remove-widget',
  computed<DashboardRemoveWidget>(() => ({
    disabled: !props.canRemove,
    remove: () => emit('remove', props.widgetConfig.id),
  })),
);

const RESIZE_HANDLES: { edge: ResizeEdge; class: string }[] = [
  { edge: 'w', class: 'inset-y-5 -left-1.5 w-3 cursor-ew-resize' },
  { edge: 'e', class: 'inset-y-5 -right-1.5 w-3 cursor-ew-resize' },
  { edge: 's', class: 'inset-x-5 -bottom-1.5 h-3 cursor-ns-resize' },
  { edge: 'sw', class: 'bottom-0 left-0 size-5 cursor-nesw-resize' },
  { edge: 'se', class: 'right-0 bottom-0 size-5 cursor-nwse-resize' },
];

// While resizing, the card follows the pointer and its grid-snapped box shows as a placeholder.
const cardStyle = computed(() =>
  props.liveRect
    ? {
        left: `${props.liveRect.left}px`,
        top: 0,
        width: `${props.liveRect.width}px`,
        height: `${props.liveRect.height}px`,
      }
    : { left: 0, top: 0, width: '100%', height: '100%' },
);

const def = computed(() => WIDGET_REGISTRY[props.widgetConfig.widgetId]);

const asyncComponent = computed(() => {
  const widgetId = props.widgetConfig.widgetId;
  const loadWidget = def.value?.component;
  if (!loadWidget) return null;
  let component = asyncComponents.get(widgetId);
  if (!component) {
    component = defineAsyncComponent({
      // A failed import is dropped so the next mount retries it instead of reusing the rejection.
      loader: () =>
        loadWidget().catch((error) => {
          asyncComponents.delete(widgetId);
          throw error;
        }),
      loadingComponent: WidgetSkeleton,
    });
    asyncComponents.set(widgetId, component);
  }
  return component;
});

const componentProps = computed(() => {
  if (!def.value) return {};
  return def.value.needsPeriod ? { selectedPeriod: props.currentPeriod } : {};
});
</script>

<template>
  <div v-if="def" :data-widget-id="widgetConfig.widgetId" class="group/widget relative h-full">
    <div v-if="liveRect" aria-hidden="true" class="bg-primary/20 absolute inset-0 rounded-lg" />

    <div
      :class="
        editable
          ? cn(
              'absolute',
              !liveRect && 'motion-safe:transition-[left,width,height] motion-safe:duration-200 motion-safe:ease-out',
            )
          : 'h-full'
      "
      :style="editable ? cardStyle : undefined"
    >
      <component :is="asyncComponent" v-bind="componentProps" />

      <div
        v-for="handle in editable ? RESIZE_HANDLES : []"
        :key="handle.edge"
        :class="cn('absolute z-(--z-over-default) touch-none', handle.class)"
        :data-resize-edge="handle.edge"
        @pointerdown="emit('resize-start', { edge: handle.edge, event: $event })"
      >
        <span
          v-if="handle.edge === 'se'"
          aria-hidden="true"
          class="border-muted-foreground absolute right-1.5 bottom-1.5 size-2.5 rounded-br-sm border-r-2 border-b-2 opacity-0 transition-opacity group-hover/widget:opacity-100"
        />
      </div>
    </div>
  </div>
</template>
