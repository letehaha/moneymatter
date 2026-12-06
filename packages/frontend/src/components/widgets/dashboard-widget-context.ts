import type { DashboardWidgetConfig } from '@/api/user-settings';
import { computed, inject, ref, type Ref } from 'vue';

import { WIDGET_REGISTRY } from './widget-registry';

export const WIDGET_SETTINGS_REGISTRY = 'widget-settings-registry';

export interface WidgetSettingsRegistry {
  register: () => () => void;
}

export interface DashboardRemoveWidget {
  remove: () => void;
  disabled: boolean;
}

/** Grid cells the widget occupies; null when it renders at its natural height (stacked layout, other pages). */
export interface DashboardWidgetSize {
  w: number;
  h: number;
}

// The full layouts are drawn for the default 6 rows; 2 columns is the narrowest a widget can go.
const SHORT_MAX_ROWS = 5;
const NARROW_MAX_COLS = 2;

/** Which compact layout a dashboard widget needs for its current grid size. */
export function useDashboardWidgetSize() {
  const size = inject<Ref<DashboardWidgetSize | null>>('dashboard-widget-size', ref(null));

  const isShort = computed(() => !!size.value && size.value.h <= SHORT_MAX_ROWS);
  const isNarrow = computed(() => !!size.value && size.value.w <= NARROW_MAX_COLS);

  return { isShort, isNarrow, isCompact: computed(() => isShort.value || isNarrow.value) };
}

/** Dashboard-only context a widget's settings menu reads; empty when the widget renders elsewhere. */
export function useDashboardWidgetContext() {
  const widgetConfig = inject<Ref<DashboardWidgetConfig> | null>('dashboard-widget-config', null);
  const isDraggable = inject<Ref<boolean>>('dashboard-widget-draggable', ref(false));
  const removeWidget = inject<Ref<DashboardRemoveWidget | null>>('dashboard-remove-widget', ref(null));
  const saveWidgetConfig = inject<
    ((params: { widgetId: string; config: Record<string, unknown> }) => Promise<void>) | null
  >('dashboard-save-widget-config', null);

  const configOptions = computed(() =>
    widgetConfig?.value ? (WIDGET_REGISTRY[widgetConfig.value.widgetId]?.configOptions ?? []) : [],
  );

  return { widgetConfig, isDraggable, removeWidget, saveWidgetConfig, configOptions };
}
