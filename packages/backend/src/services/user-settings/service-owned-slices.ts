import { DASHBOARD_GRID_POSITION_KEYS, type SettingsSchema } from '@models/user-settings.model';
import mergeWith from 'lodash/mergeWith';
import omit from 'lodash/omit';

/**
 * Settings paths writable only through their own endpoints, which enforce invariants a
 * wholesale write cannot, such as the outbound URL guard and key encryption on AI connections,
 * or a feature pick naming a connection that exists. `PUT /user/settings` and
 * `PATCH /user/settings` drop these paths from the request.
 */
const SERVICE_OWNED_SETTING_PATHS = ['onboarding', 'ai.connections', 'ai.featureConfigs', 'fireHistory'] as const;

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
    merged.dashboard.widgets = keepStoredGridPositions({
      widgets: merged.dashboard.widgets,
      storedWidgets: stored.dashboard?.widgets ?? [],
    });
  }

  return merged;
};

type DashboardWidget = NonNullable<SettingsSchema['dashboard']>['widgets'][number];

/**
 * Shipped iOS builds send widgets with only `colSpan`/`rowSpan`, so a widget with no grid
 * position keeps the one stored under its `widgetId`, or the web layout would be wiped.
 */
const keepStoredGridPositions = ({
  widgets,
  storedWidgets,
}: {
  widgets: DashboardWidget[];
  storedWidgets: DashboardWidget[];
}): DashboardWidget[] =>
  widgets.map((widget) => {
    if (DASHBOARD_GRID_POSITION_KEYS.some((key) => widget[key] !== undefined)) return widget;

    const stored = storedWidgets.find((candidate) => candidate.widgetId === widget.widgetId);
    if (!stored || DASHBOARD_GRID_POSITION_KEYS.some((key) => stored[key] === undefined)) return widget;

    return { ...widget, x: stored.x, y: stored.y, w: stored.w, h: stored.h };
  });
