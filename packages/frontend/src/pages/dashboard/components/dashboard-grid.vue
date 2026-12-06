<script lang="ts" setup>
import type { PlacedDashboardWidget } from '@/api/user-settings';
import { LayoutGridIcon } from '@lucide/vue';
import { useElementSize, useMediaQuery } from '@vueuse/core';
import { GridItem, GridLayout } from 'grid-layout-plus';
import { computed, inject, provide, ref, useTemplateRef, watch } from 'vue';

import { DASHBOARD_LAYOUT_KEY } from '../composables/use-dashboard-layout';
import { useWidgetResize } from '../composables/use-widget-resize';
import type { Period } from '../types';
import { DASHBOARD_GAP_PX, DASHBOARD_GRID_COLS, DASHBOARD_ROW_HEIGHT_PX, sortByPosition } from '../utils/place-widgets';
import DashboardWidgetSlot from './dashboard-widget-slot.vue';

defineProps<{
  currentPeriod: Period;
}>();

const { layout, isReady, isInteracting, density, freePlacement, commit, removeWidget, saveWidgetConfigDirect } =
  inject(DASHBOARD_LAYOUT_KEY)!;

provide('dashboard-save-widget-config', saveWidgetConfigDirect);

const GRID_MIN_WIDTH_PX = 672;
// Lets a widget be dragged below the last one.
const GHOST_EXTRA_ROWS = 6;
// The card header is the drag handle; its controls and links keep working.
const DRAG_IGNORE_FROM = "a, button, input, select, textarea, [role='combobox'], [role='switch'], [role='tab']";

// Measured instead of a CSS container query: `container-type` would capture widgets' position: fixed panels.
const container = useTemplateRef('container');
const { width: containerWidth } = useElementSize(container);
const isStacked = computed(() => containerWidth.value < GRID_MIN_WIDTH_PX);
// The library sets touch-action: none on draggable items, which would block scrolling on touch screens.
const hasFinePointer = useMediaQuery('(pointer: fine)');
const isEditable = computed(() => isReady.value && hasFinePointer.value);

const gapPx = computed(() => DASHBOARD_GAP_PX[density.value]);
const gap = computed(() => `${gapPx.value}px`);
const gridMargin = computed(() => [gapPx.value, gapPx.value]);
const gridStyle = computed(() => ({
  gap: gap.value,
  gridTemplateColumns: `repeat(${DASHBOARD_GRID_COLS}, minmax(0, 1fr))`,
  gridAutoRows: `${DASHBOARD_ROW_HEIGHT_PX}px`,
}));

const stackedWidgets = computed(() => sortByPosition({ widgets: layout.value }));
const canRemove = computed(() => layout.value.length > 1);

const { startResize, liveRect } = useWidgetResize({
  widgets: layout,
  gridWidth: containerWidth,
  gapPx,
  stackUpward: computed(() => !freePlacement.value),
  isResizing: isInteracting,
  onResizeEnd: () => commit(),
});

// Items animate their position, so they stay hidden and still until the library has measured the grid.
const isLayoutReady = ref(false);
const onLayoutReady = () => requestAnimationFrame(() => (isLayoutReady.value = true));

// The library also emits layout-updated whenever the layout prop is replaced, e.g. on each resize step.
const isDragging = ref(false);
const onDragMove = () => {
  // Dragging by the header would otherwise extend a text selection across every widget it passes.
  if (!isDragging.value) window.getSelection()?.removeAllRanges();
  isDragging.value = true;
  isInteracting.value = true;
};
const onLayoutUpdated = () => {
  if (!isDragging.value) return;
  isDragging.value = false;
  isInteracting.value = false;
  commit();
};

watch(isStacked, (stacked) => {
  if (stacked) isLayoutReady.value = false;
});

const ghostCellCount = computed(
  () =>
    (Math.max(0, ...layout.value.map((w: PlacedDashboardWidget) => w.y + w.h)) + GHOST_EXTRA_ROWS) *
    DASHBOARD_GRID_COLS,
);
</script>

<template>
  <div ref="container">
    <div v-if="layout.length === 0" class="text-muted-foreground flex flex-col items-center justify-center gap-3 py-20">
      <LayoutGridIcon class="size-12 opacity-50" />
      <p class="text-sm">{{ $t('dashboard.editMode.emptyState') }}</p>
    </div>

    <template v-else-if="containerWidth > 0">
      <div v-if="isStacked" class="grid grid-cols-1" :style="{ gap }">
        <DashboardWidgetSlot
          v-for="widget in stackedWidgets"
          :key="widget.widgetId"
          :widget-config="widget"
          stacked
          :can-remove="canRemove"
          :current-period="currentPeriod"
          @remove="(widgetId) => removeWidget({ widgetId })"
        />
      </div>

      <!-- The library pads the grid by one gap on every side; the negative margin cancels it. -->
      <!-- Size changes animate too; the dragged item stays unanimated so it tracks the pointer. -->
      <div
        v-else
        :class="[
          'group/grid relative',
          isInteracting && 'select-none',
          isLayoutReady
            ? 'motion-safe:[&_.vgl-item:not(.vgl-item--dragging,.vgl-item--placeholder)]:transition-[transform,width,height] motion-safe:[&_.vgl-item:not(.vgl-item--dragging,.vgl-item--placeholder)]:duration-200 motion-safe:[&_.vgl-item:not(.vgl-item--dragging,.vgl-item--placeholder)]:ease-out'
            : 'invisible [&_.vgl-item]:transition-none [&_.vgl-layout]:transition-none',
        ]"
        :data-interacting="isInteracting || undefined"
        :style="{ margin: `-${gap}` }"
      >
        <div
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 grid content-start overflow-hidden opacity-0 transition-opacity group-has-[.vgl-item--dragging]/grid:opacity-100 group-data-interacting/grid:opacity-100"
          :style="{ ...gridStyle, padding: gap }"
        >
          <div v-for="n in ghostCellCount" :key="n" class="bg-muted/60 rounded-lg" />
        </div>

        <GridLayout
          :layout="layout"
          :col-num="DASHBOARD_GRID_COLS"
          :row-height="DASHBOARD_ROW_HEIGHT_PX"
          :margin="gridMargin"
          :vertical-compact="!freePlacement"
          :is-draggable="isEditable"
          :is-resizable="false"
          class="[--vgl-placeholder-bg:var(--color-primary)]"
          @layout-ready="onLayoutReady"
          @layout-updated="onLayoutUpdated"
        >
          <GridItem
            v-for="widget in layout"
            :key="widget.i"
            :i="widget.i"
            :x="widget.x"
            :y="widget.y"
            :w="widget.w"
            :h="widget.h"
            :class="liveRect?.widgetId === widget.i && 'z-(--z-over-default)'"
            drag-allow-from=".widget-drag-handle"
            :drag-ignore-from="DRAG_IGNORE_FROM"
            @move="onDragMove"
          >
            <DashboardWidgetSlot
              :widget-config="widget"
              :can-remove="canRemove"
              :current-period="currentPeriod"
              :editable="isEditable"
              :live-rect="liveRect?.widgetId === widget.i ? liveRect : null"
              @remove="(widgetId) => removeWidget({ widgetId })"
              @resize-start="({ edge, event }) => startResize({ widgetId: widget.widgetId, edge, event })"
            />
          </GridItem>
        </GridLayout>
      </div>
    </template>
  </div>
</template>
