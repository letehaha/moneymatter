import type { DashboardDensity, PlacedDashboardWidget, StoredDashboardWidget } from '@/api/user-settings';
import { DEFAULT_DASHBOARD_LAYOUT, WIDGET_REGISTRY } from '@/components/widgets/widget-registry';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { assignDashboardWidgetIds } from '@bt/shared/types';
import { useLocalStorage } from '@vueuse/core';
import { cloneDeep, isEqual } from 'lodash-es';
import { computed, type InjectionKey, ref, watch } from 'vue';

import { compactUpward, placeWidgets, sortByPosition, toStoredWidget } from '../utils/place-widgets';

/** `i` is the item id grid-layout-plus tracks; it mirrors `id`. */
export type DraftDashboardWidget = PlacedDashboardWidget & { i: string };

export interface DashboardLayoutSnapshot {
  widgets: PlacedDashboardWidget[];
  density: DashboardDensity;
  freePlacement: boolean;
}

const UNDO_LIMIT = 50;

const toDraft = (widget: PlacedDashboardWidget): DraftDashboardWidget => ({ ...cloneDeep(widget), i: widget.id });

const toSnapshotWidgets = ({ widgets }: { widgets: StoredDashboardWidget[] }) =>
  sortByPosition({
    widgets: placeWidgets({
      widgets: assignDashboardWidgetIds({ widgets: widgets.filter((w) => Object.hasOwn(WIDGET_REGISTRY, w.widgetId)) }),
    }),
  }).map(toStoredWidget);

export function useDashboardLayout() {
  const { data: settings, patchAsync } = useUserSettings();

  const cachedLayout = useLocalStorage<StoredDashboardWidget[]>('dashboard-layout', DEFAULT_DASHBOARD_LAYOUT);
  const cachedWidgets = Array.isArray(cachedLayout.value) ? cachedLayout.value : DEFAULT_DASHBOARD_LAYOUT;
  const cachedDensity = useLocalStorage<DashboardDensity>('dashboard-density', 'standard');
  const cachedFreePlacement = useLocalStorage('dashboard-free-placement', false);

  const serverSnapshot = computed<DashboardLayoutSnapshot | null>(() => {
    if (!settings.value) return null;
    const saved = settings.value.dashboard?.widgets;
    return {
      widgets: toSnapshotWidgets({ widgets: saved && saved.length > 0 ? saved : DEFAULT_DASHBOARD_LAYOUT }),
      density: settings.value.dashboard?.density ?? 'standard',
      freePlacement: settings.value.dashboard?.freePlacement ?? false,
    };
  });

  // What the server holds once every queued save lands; the grid edits `layout`, a mutable copy of it.
  const committed = ref<DashboardLayoutSnapshot>({
    widgets: toSnapshotWidgets({ widgets: cachedWidgets }),
    density: cachedDensity.value,
    freePlacement: cachedFreePlacement.value,
  });
  const layout = ref<DraftDashboardWidget[]>(committed.value.widgets.map(toDraft));
  const undoStack = ref<DashboardLayoutSnapshot[]>([]);
  const pendingSaves = ref(0);
  const isInteracting = ref(false);
  let saveQueue = Promise.resolve();
  let hasFailedSave = false;

  const isReady = computed(() => !!settings.value);
  const density = computed(() => committed.value.density);
  const freePlacement = computed(() => committed.value.freePlacement);
  const canUndo = computed(() => undoStack.value.length > 0);
  const availableWidgets = computed(() => {
    const placedTypes = new Set(layout.value.map((w) => w.widgetId));
    return Object.values(WIDGET_REGISTRY).filter((def) => def.multiInstance || !placedTypes.has(def.id));
  });

  const applySnapshot = ({ snapshot }: { snapshot: DashboardLayoutSnapshot }) => {
    committed.value = snapshot;
    layout.value = snapshot.widgets.map(toDraft);
  };

  watch(
    [serverSnapshot, pendingSaves, isInteracting],
    ([server]) => {
      if (!server || pendingSaves.value > 0 || isInteracting.value || isEqual(server, committed.value)) return;
      applySnapshot({ snapshot: server });
    },
    { immediate: true },
  );

  watch(committed, (snapshot) => {
    if (!isReady.value) return;
    cachedLayout.value = snapshot.widgets;
    cachedDensity.value = snapshot.density;
    cachedFreePlacement.value = snapshot.freePlacement;
  });

  /**
   * Queued saves after a failure are skipped until the queue drains: their snapshots contain the
   * failed change, so writing them would leave the server ahead of the rolled-back UI.
   */
  const persist = ({ snapshot }: { snapshot: DashboardLayoutSnapshot }): Promise<void> => {
    committed.value = snapshot;
    pendingSaves.value++;
    const save = saveQueue.then(async () => {
      if (hasFailedSave) throw new Error('Dashboard save skipped after an earlier save failed');
      await patchAsync({ dashboard: cloneDeep(snapshot) });
    });
    saveQueue = save
      .catch(() => {
        hasFailedSave = true;
        undoStack.value = [];
        if (serverSnapshot.value) applySnapshot({ snapshot: serverSnapshot.value });
      })
      .then(() => {
        pendingSaves.value--;
        if (pendingSaves.value === 0) hasFailedSave = false;
      });
    return save;
  };

  const persistLayout = ({ snapshot }: { snapshot: DashboardLayoutSnapshot }) =>
    persist({ snapshot }).then(
      () => true,
      () => false,
    );

  /** Saves the current `layout` (plus any option change) as one undoable step. */
  const commit = (options: Partial<Pick<DashboardLayoutSnapshot, 'density' | 'freePlacement'>> = {}) => {
    // Before settings load, `committed` may be a stale localStorage copy that must not overwrite the server.
    if (!isReady.value) {
      layout.value = committed.value.widgets.map(toDraft);
      return Promise.resolve(false);
    }
    const snapshot: DashboardLayoutSnapshot = {
      widgets: sortByPosition({ widgets: layout.value }).map(toStoredWidget),
      density: options.density ?? committed.value.density,
      freePlacement: options.freePlacement ?? committed.value.freePlacement,
    };
    if (isEqual(snapshot, committed.value)) return Promise.resolve(true);

    undoStack.value = [...undoStack.value.slice(1 - UNDO_LIMIT), committed.value];
    trackAnalyticsEvent({ event: 'dashboard_layout_saved', properties: { widget_count: snapshot.widgets.length } });
    return persistLayout({ snapshot });
  };

  /** Restores the previous layout; widget settings stay as they are now. */
  const undo = () => {
    const previous = undoStack.value.at(-1);
    if (!previous) return Promise.resolve(false);
    undoStack.value = undoStack.value.slice(0, -1);

    const currentConfigs = new Map(committed.value.widgets.map((w) => [w.id, w.config]));
    const snapshot: DashboardLayoutSnapshot = {
      ...previous,
      widgets: previous.widgets.map((w) =>
        currentConfigs.has(w.id) ? toStoredWidget({ ...w, config: currentConfigs.get(w.id) }) : w,
      ),
    };
    layout.value = snapshot.widgets.map(toDraft);
    return persistLayout({ snapshot });
  };

  const clearUndo = () => {
    undoStack.value = [];
  };

  const removeWidget = ({ id }: { id: string }) => {
    const remaining = layout.value.filter((w) => w.id !== id);
    layout.value = committed.value.freePlacement ? remaining : compactUpward({ widgets: remaining });
    return commit();
  };

  const addWidgets = ({ widgetIds }: { widgetIds: string[] }) => {
    const added = widgetIds.flatMap((widgetId) => {
      const def = WIDGET_REGISTRY[widgetId];
      return def ? [{ widgetId, w: def.defaultW, h: def.defaultH }] : [];
    });
    layout.value = placeWidgets({ widgets: assignDashboardWidgetIds({ widgets: [...layout.value, ...added] }) }).map(
      toDraft,
    );
    return commit();
  };

  const setDensity = ({ density: next }: { density: DashboardDensity }) => commit({ density: next });

  const setFreePlacement = ({ freePlacement: next }: { freePlacement: boolean }) => {
    if (!next) layout.value = compactUpward({ widgets: layout.value });
    return commit({ freePlacement: next });
  };

  /** Default sizes, re-placed first-fit in row order; configs are kept. */
  const resetWidgetSizes = () => {
    const resized = sortByPosition({ widgets: layout.value }).map(({ widgetId, id, config }) => {
      const def = WIDGET_REGISTRY[widgetId]!;
      return { widgetId, id, w: def.defaultW, h: def.defaultH, ...(config && { config }) };
    });
    layout.value = placeWidgets({ widgets: resized }).map(toDraft);
    return commit();
  };

  /** Not undoable, and built from `committed` so an in-progress gesture never leaks into the save. */
  const saveWidgetConfigDirect = ({ id, config }: { id: string; config: Record<string, unknown> }) => {
    if (!isReady.value) return Promise.resolve();
    const target = layout.value.find((widget) => widget.id === id);
    if (!target) return Promise.reject(new Error(`Dashboard widget ${id} is not on the dashboard`));
    const merge = <T extends PlacedDashboardWidget>(widget: T): T =>
      widget.id === id ? { ...widget, config: { ...widget.config, ...config } } : widget;

    layout.value = layout.value.map(merge);
    trackAnalyticsEvent({ event: 'dashboard_widget_config_saved', properties: { widget_id: target.widgetId } });
    return persist({ snapshot: { ...committed.value, widgets: committed.value.widgets.map(merge) } });
  };

  return {
    layout,
    isReady,
    isInteracting,
    density,
    freePlacement,
    canUndo,
    availableWidgets,
    commit,
    undo,
    clearUndo,
    removeWidget,
    addWidgets,
    setDensity,
    setFreePlacement,
    resetWidgetSizes,
    saveWidgetConfigDirect,
  };
}

export type DashboardLayout = ReturnType<typeof useDashboardLayout>;

export const DASHBOARD_LAYOUT_KEY: InjectionKey<DashboardLayout> = Symbol('dashboard-layout');
