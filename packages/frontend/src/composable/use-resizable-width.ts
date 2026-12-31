import { tryOnScopeDispose, useLocalStorage } from '@vueuse/core';
import { type MaybeRefOrGetter, computed, readonly, ref, toValue } from 'vue';

/** Bounds shared by the settings and analytics navigation panels. */
export const SUB_NAV_WIDTH = { minWidth: 140, maxWidth: 360, defaultWidth: 208 } as const;

/**
 * Drag-to-resize size persisted in localStorage. `edge` is the side the handle sits on:
 * dragging a left-edge handle leftwards widens the element; a `top`/`bottom` edge resizes the
 * height instead, returned as `width`. `maxWidth` wins over `minWidth` when a dynamic max drops below the min.
 * An infinite `defaultWidth` means "auto": it resolves to `maxWidth`, and a drag that reaches the max returns to it.
 */
export const useResizableWidth = ({
  storageKey,
  minWidth,
  maxWidth,
  defaultWidth,
  edge,
}: {
  storageKey: string;
  minWidth: number;
  maxWidth: MaybeRefOrGetter<number>;
  defaultWidth: number;
  edge: 'left' | 'right' | 'top' | 'bottom';
}) => {
  // useLocalStorage catches storage errors, so blocked storage keeps the width in memory for the session.
  const storedWidth = useLocalStorage(storageKey, defaultWidth);
  const isResizing = ref(false);
  let stopDrag: (() => void) | undefined;

  const clampWidth = ({ width }: { width: number }) =>
    Math.max(0, Math.min(toValue(maxWidth), Math.max(minWidth, Math.round(width))));

  const isDefault = computed(() => !Number.isFinite(storedWidth.value) || storedWidth.value === defaultWidth);
  const width = computed(() => clampWidth({ width: isDefault.value ? defaultWidth : storedWidth.value }));

  // Listeners live on window so the drag still ends if the handle unmounts mid-drag.
  const startResize = (event: PointerEvent) => {
    if (stopDrag) return;
    const handle = event.currentTarget as HTMLElement;
    const axis = edge === 'top' || edge === 'bottom' ? 'clientY' : 'clientX';
    const startPosition = event[axis];
    // Not `width.value`: a non-reactive `maxWidth` may have changed since that computed ran.
    const startWidth = clampWidth({ width: isDefault.value ? defaultWidth : storedWidth.value });
    const direction = edge === 'left' || edge === 'top' ? -1 : 1;
    handle.setPointerCapture(event.pointerId);
    isResizing.value = true;

    const controller = new AbortController();
    stopDrag = () => {
      controller.abort();
      stopDrag = undefined;
      isResizing.value = false;
    };
    const onMove = (move: PointerEvent) => {
      const next = clampWidth({ width: startWidth + (move[axis] - startPosition) * direction });
      storedWidth.value = !Number.isFinite(defaultWidth) && next === toValue(maxWidth) ? defaultWidth : next;
    };
    window.addEventListener('pointermove', onMove, { signal: controller.signal });
    window.addEventListener('pointerup', stopDrag, { signal: controller.signal });
    window.addEventListener('pointercancel', stopDrag, { signal: controller.signal });
  };

  const resetWidth = () => {
    storedWidth.value = defaultWidth;
  };

  tryOnScopeDispose(() => stopDrag?.());

  return { width, isDefault, isResizing: readonly(isResizing), startResize, resetWidth };
};
