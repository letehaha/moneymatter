import { type MaybeComputedElementRef, useDebounceFn, useResizeObserver } from '@vueuse/core';
import { inject } from 'vue';

const DASHBOARD_SETTLE_MS = 100;

/**
 * Redraws a chart when its container changes size. A dashboard card changes size on every frame
 * while it is resized or animates, so there the redraw waits until the size settles.
 */
export function useChartResizeObserver({ target, render }: { target: MaybeComputedElementRef; render: () => void }) {
  const isOnDashboard = inject<boolean>('dashboard-widget-stretch', false);
  const renderSettled = useDebounceFn(render, DASHBOARD_SETTLE_MS);
  let drawnElement: Element | undefined;

  useResizeObserver(target, ([entry]) => {
    if (isOnDashboard && entry?.target === drawnElement) {
      void renderSettled();
      return;
    }
    drawnElement = entry?.target;
    render();
  });
}
