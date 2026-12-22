import { assignDashboardWidgetIds } from '@bt/shared/types';
import { DASHBOARD_GRID_POSITION_KEYS, type SettingsSchema } from '@models/user-settings.model';
import groupBy from 'lodash/groupBy';
import mergeWith from 'lodash/mergeWith';
import omit from 'lodash/omit';

/**
 * Settings paths writable only through their own endpoints, which enforce invariants a
 * wholesale write cannot, such as the outbound URL guard and key encryption on AI connections,
 * or a feature pick naming a connection that exists. `PUT /user/settings` and
 * `PATCH /user/settings` drop these paths from the request.
 *
 * `ai.chat` is written by `PUT /chat/settings`, which recomputes every thread's expiry in the same
 * transaction; a stale cached settings object sent back whole must never write an old retention
 * without that recompute.
 */
const SERVICE_OWNED_SETTING_PATHS = [
  'onboarding',
  'ai.connections',
  'ai.featureConfigs',
  'ai.chat',
  'fireHistory',
] as const;

export const stripServiceOwnedSlices = <T extends object>({ settings }: { settings: T }): T =>
  omit(settings, [...SERVICE_OWNED_SETTING_PATHS]) as unknown as T;

/**
 * Deep-merges into the stored settings: an absent key never erases one, and the customizer
 * replaces arrays wholesale so an incoming array is the full list. A shallow spread would be
 * wrong here, because a request carrying a partial `ai` object would drop the stored connections
 * alongside it.
 */
export const mergeIntoStoredSettings = ({
  stored,
  incoming,
}: {
  stored: SettingsSchema;
  incoming: object;
}): SettingsSchema => {
  const merged = mergeWith({}, stored, incoming, (_current, next) =>
    Array.isArray(next) ? next : undefined,
  ) as SettingsSchema;

  if (merged.dashboard?.widgets) {
    merged.dashboard.widgets = restoreFromStoredWidgets({
      widgets: merged.dashboard.widgets,
      storedWidgets: stored.dashboard?.widgets ?? [],
    });
  }

  return merged;
};

type DashboardWidget = NonNullable<SettingsSchema['dashboard']>['widgets'][number];

/**
 * Shipped iOS builds send widgets with only `widgetId`, `colSpan`, `rowSpan` and `config`. A widget
 * without an `id` takes the `id` and grid position of the stored widget of its type at the same
 * place among that type's widgets, or the web layout would be wiped.
 */
const restoreFromStoredWidgets = ({
  widgets,
  storedWidgets,
}: {
  widgets: DashboardWidget[];
  storedWidgets: DashboardWidget[];
}): DashboardWidget[] => {
  const storedByType = groupBy(storedWidgets, (widget) => widget.widgetId);
  const seenByType: Record<string, number> = {};
  const incomingIds = new Set(widgets.flatMap((widget) => (widget.id ? [widget.id] : [])));

  const restored = widgets.map((widget) => {
    const index = seenByType[widget.widgetId] ?? 0;
    seenByType[widget.widgetId] = index + 1;
    if (widget.id) return widget;

    const stored = storedByType[widget.widgetId]?.[index];
    if (!stored) return widget;

    const hasPosition = DASHBOARD_GRID_POSITION_KEYS.some((key) => widget[key] !== undefined);
    const storedHasPosition = DASHBOARD_GRID_POSITION_KEYS.every((key) => stored[key] !== undefined);

    return {
      ...widget,
      ...(stored.id && !incomingIds.has(stored.id) && { id: stored.id }),
      ...(!hasPosition && storedHasPosition && { x: stored.x, y: stored.y, w: stored.w, h: stored.h }),
    };
  });

  return assignDashboardWidgetIds({ widgets: restored });
};
