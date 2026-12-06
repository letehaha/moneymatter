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
