import { DEFAULT_WIDGET_MIN_SIZE, WIDGET_REGISTRY } from '@/components/widgets/widget-registry';
import { onScopeDispose, ref, type Ref } from 'vue';

import {
  DASHBOARD_GRID_COLS,
  DASHBOARD_ROW_HEIGHT_PX,
  DASHBOARD_WIDGET_MAX_H,
  clamp,
  keepUnchangedWidgets,
  resizeRect,
  resizeWidget,
  type ResizeEdge,
} from '../utils/place-widgets';
import type { DraftDashboardWidget } from './use-dashboard-layout';

export const widgetMinSize = ({ widgetId }: { widgetId: string }) => ({
  minW: WIDGET_REGISTRY[widgetId]?.minW ?? DEFAULT_WIDGET_MIN_SIZE.w,
  minH: WIDGET_REGISTRY[widgetId]?.minH ?? DEFAULT_WIDGET_MIN_SIZE.h,
});

/** The resized card's pixel box, relative to its grid-snapped box. */
export interface LiveResizeRect {
  widgetId: string;
  left: number;
  width: number;
  height: number;
}

/**
 * Edge and corner resizing, done here because grid-layout-plus only resizes from the bottom-right.
 * Every move recomputes from the layout at pointerdown, so shrinking back restores pushed widgets.
 */
export function useWidgetResize({
  widgets,
  gridWidth,
  gapPx,
  stackUpward,
  isResizing,
  onResizeEnd,
}: {
  widgets: Ref<DraftDashboardWidget[]>;
  gridWidth: Ref<number>;
  gapPx: Ref<number>;
  stackUpward: Ref<boolean>;
  isResizing: Ref<boolean>;
  onResizeEnd: () => void;
}) {
  const liveRect = ref<LiveResizeRect | null>(null);
  let endActiveResize: (() => void) | null = null;

  const startResize = ({ widgetId, edge, event }: { widgetId: string; edge: ResizeEdge; event: PointerEvent }) => {
    if (endActiveResize) return;
    // A private copy: grid-layout-plus mutates the live items in place.
    const snapshot = widgets.value.map((widget) => ({ ...widget }));
    const start = snapshot.find((widget) => widget.widgetId === widgetId);
    if (!start || event.button !== 0) return;

    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);

    const colStep = (gridWidth.value + gapPx.value) / DASHBOARD_GRID_COLS;
    const rowStep = DASHBOARD_ROW_HEIGHT_PX + gapPx.value;
    const { minW, minH } = widgetMinSize({ widgetId });
    const startLeft = start.x * colStep;
    const startRight = startLeft + start.w * colStep - gapPx.value;
    const startHeight = start.h * rowStep - gapPx.value;
    const minWidth = minW * colStep - gapPx.value;
    let lastRect = `${start.x}:${start.w}:${start.h}`;
    isResizing.value = true;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - event.clientX;
      const dy = moveEvent.clientY - event.clientY;
      const rect = resizeRect({
        start,
        edge,
        dCols: Math.round(dx / colStep),
        dRows: Math.round(dy / rowStep),
        minW,
        minH,
      });

      const left = edge.endsWith('w')
        ? clamp({ value: startLeft + dx, min: 0, max: startRight - minWidth })
        : startLeft;
      const right = edge.endsWith('e')
        ? clamp({ value: startRight + dx, min: startLeft + minWidth, max: gridWidth.value })
        : startRight;
      const height = edge.startsWith('s')
        ? clamp({
            value: startHeight + dy,
            min: minH * rowStep - gapPx.value,
            max: DASHBOARD_WIDGET_MAX_H * rowStep - gapPx.value,
          })
        : startHeight;
      liveRect.value = { widgetId, left: left - rect.x * colStep, width: right - left, height };

      const rectKey = `${rect.x}:${rect.w}:${rect.h}`;
      if (rectKey === lastRect) return;
      lastRect = rectKey;
      // Widgets the step leaves in place keep their object, so they do not re-render.
      widgets.value = keepUnchangedWidgets({
        previous: widgets.value,
        next: resizeWidget({ widgets: snapshot, widgetId, rect, stackUpward: stackUpward.value }),
      });
    };

    // On window, not the handle: the handle can unmount mid-gesture and would strand `isResizing`.
    const onEnd = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      endActiveResize = null;
      isResizing.value = false;
      liveRect.value = null;
      onResizeEnd();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    endActiveResize = onEnd;
  };

  onScopeDispose(() => endActiveResize?.());

  return { startResize, liveRect };
}
