import type { PlacedDashboardWidget, StoredDashboardWidget, UserSettingsSchema } from '@/api/user-settings';
import { DEFAULT_DASHBOARD_LAYOUT } from '@/components/widgets/widget-registry';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';

const settings = ref<UserSettingsSchema | null>(null);
const patchAsync = vi.fn();

vi.mock('@/composable/data-queries/user-settings', () => ({
  useUserSettings: () => ({ data: settings, patchAsync }),
}));
vi.mock('@/lib/posthog', () => ({ trackAnalyticsEvent: vi.fn() }));

import { useDashboardLayout } from './use-dashboard-layout';

// Mirrors the real mutation, which writes the server response into the settings cache.
const savePatchToCache = async (patch: UserSettingsSchema) => {
  settings.value = { ...settings.value, dashboard: { ...settings.value?.dashboard, ...patch.dashboard! } };
};

const lastPatchedWidgets = () => patchAsync.mock.calls.at(-1)![0].dashboard.widgets;

const TWO_WIDGETS: PlacedDashboardWidget[] = [
  { widgetId: 'taxes', id: 'taxes', x: 0, y: 0, w: 4, h: 6, config: { months: '6' } },
  { widgetId: 'net-worth', id: 'net-worth', x: 4, y: 0, w: 4, h: 6 },
];

const loadLayout = async ({ widgets = TWO_WIDGETS }: { widgets?: StoredDashboardWidget[] } = {}) => {
  settings.value = { dashboard: { widgets: structuredClone(widgets) } };
  const layout = useDashboardLayout();
  await nextTick();
  return layout;
};

describe('useDashboardLayout', () => {
  beforeEach(() => {
    localStorage.clear();
    patchAsync.mockReset();
    patchAsync.mockImplementation(savePatchToCache);
  });

  it('saves a move and undoes it', async () => {
    const layout = await loadLayout();

    layout.layout.value[1]!.y = 6;
    await layout.commit();
    expect(lastPatchedWidgets()[1]).toEqual({ widgetId: 'net-worth', id: 'net-worth', x: 4, y: 6, w: 4, h: 6 });
    expect(layout.canUndo.value).toBe(true);

    await layout.undo();
    expect(lastPatchedWidgets()).toEqual(TWO_WIDGETS);
    expect(layout.layout.value.map(({ y }) => y)).toEqual([0, 0]);
    expect(layout.canUndo.value).toBe(false);
  });

  it('restores a removed widget with its config on undo', async () => {
    const layout = await loadLayout();

    await layout.removeWidget({ id: 'taxes' });
    expect(lastPatchedWidgets()).toEqual([TWO_WIDGETS[1]]);

    await layout.undo();
    expect(lastPatchedWidgets()).toEqual(TWO_WIDGETS);
  });

  it('keeps a widget config change when the layout is undone', async () => {
    const layout = await loadLayout();

    layout.layout.value[1]!.y = 6;
    await layout.commit();
    await layout.saveWidgetConfigDirect({ id: 'taxes', config: { months: '3' } });
    expect(lastPatchedWidgets()[0].config).toEqual({ months: '3' });

    await layout.undo();
    expect(lastPatchedWidgets()).toEqual([{ ...TWO_WIDGETS[0], config: { months: '3' } }, TWO_WIDGETS[1]]);
  });

  it('builds a config save from the saved layout, not an unfinished gesture', async () => {
    const layout = await loadLayout();

    layout.layout.value[1]!.y = 9;
    await layout.saveWidgetConfigDirect({ id: 'taxes', config: { months: '3' } });

    expect(lastPatchedWidgets()[1]).toEqual(TWO_WIDGETS[1]);
    expect(layout.canUndo.value).toBe(false);
  });

  it('saves config on top of the default layout when no layout is saved yet', async () => {
    const layout = await loadLayout({ widgets: [] });
    const id = DEFAULT_DASHBOARD_LAYOUT[0]!.id;

    await layout.saveWidgetConfigDirect({ id, config: { spikesEnabled: false } });

    const widgets = lastPatchedWidgets();
    expect(widgets).toHaveLength(DEFAULT_DASHBOARD_LAYOUT.length);
    expect(widgets.find((w: { id: string }) => w.id === id).config).toEqual({
      spikesEnabled: false,
    });
  });

  it('leaves the layout alone when an unrelated setting changes', async () => {
    const layout = await loadLayout();
    const before = layout.layout.value;

    settings.value = { ...settings.value, locale: 'uk' };
    await nextTick();

    expect(layout.layout.value).toBe(before);
  });

  it('takes a layout changed elsewhere', async () => {
    const layout = await loadLayout();

    settings.value = { dashboard: { widgets: [{ widgetId: 'taxes', x: 2, y: 0, w: 4, h: 6 }] } };
    await nextTick();

    expect(layout.layout.value.map(({ widgetId, x }) => ({ widgetId, x }))).toEqual([{ widgetId: 'taxes', x: 2 }]);
  });

  it('reverts to the saved layout and drops undo history when a save fails', async () => {
    const layout = await loadLayout();
    patchAsync.mockRejectedValueOnce(new Error('offline'));

    expect(await layout.removeWidget({ id: 'taxes' })).toBe(false);

    expect(layout.layout.value.map(({ widgetId }) => widgetId)).toEqual(['taxes', 'net-worth']);
    expect(layout.canUndo.value).toBe(false);
  });

  it('does not save or add an undo step when the layout is unchanged', async () => {
    const layout = await loadLayout();

    expect(await layout.commit()).toBe(true);

    expect(patchAsync).not.toHaveBeenCalled();
    expect(layout.canUndo.value).toBe(false);
  });

  it('drops saves queued behind a failed one so the server keeps the rolled-back layout', async () => {
    const layout = await loadLayout();
    patchAsync.mockRejectedValueOnce(new Error('offline'));

    layout.layout.value[1]!.y = 6;
    const first = layout.commit();
    layout.layout.value[0]!.y = 6;
    const second = layout.commit();

    expect(await Promise.all([first, second])).toEqual([false, false]);
    expect(patchAsync).toHaveBeenCalledTimes(1);
    expect(layout.layout.value.map(({ widgetId, x, y, w, h }) => ({ widgetId, x, y, w, h }))).toEqual(
      TWO_WIDGETS.map(({ widgetId, x, y, w, h }) => ({ widgetId, x, y, w, h })),
    );
  });

  it('does not save a layout change made before settings load', async () => {
    settings.value = null;
    const layout = useDashboardLayout();
    const id = layout.layout.value[0]!.id;

    expect(await layout.removeWidget({ id })).toBe(false);

    expect(patchAsync).not.toHaveBeenCalled();
    expect(layout.layout.value.map((w) => w.id)).toContain(id);
  });

  it('rejects a failed config save while a failed layout save resolves false', async () => {
    const layout = await loadLayout();
    const error = new Error('offline');
    patchAsync.mockRejectedValueOnce(error);
    await expect(layout.saveWidgetConfigDirect({ id: 'taxes', config: { months: '3' } })).rejects.toBe(error);

    patchAsync.mockRejectedValueOnce(error);
    layout.layout.value[1]!.y = 6;
    await expect(layout.commit()).resolves.toBe(false);
  });

  it('resets sizes to the defaults and re-places widgets in row order, keeping configs', async () => {
    const layout = await loadLayout({
      widgets: [
        { widgetId: 'balance-trend', x: 0, y: 6, w: 12, h: 3, config: { spikesEnabled: false } },
        { widgetId: 'latest-records', x: 0, y: 0, w: 3, h: 12 },
        { widgetId: 'taxes', x: 3, y: 0, w: 2, h: 2 },
      ],
    });

    await layout.resetWidgetSizes();

    expect(lastPatchedWidgets()).toEqual([
      { widgetId: 'latest-records', id: 'latest-records', x: 0, y: 0, w: 4, h: 6 },
      { widgetId: 'taxes', id: 'taxes', x: 4, y: 0, w: 4, h: 6 },
      { widgetId: 'balance-trend', id: 'balance-trend', x: 0, y: 6, w: 8, h: 6, config: { spikesEnabled: false } },
    ]);
  });

  it('adds a repeatable widget again under its own id and saves its config apart', async () => {
    const layout = await loadLayout({
      widgets: [{ widgetId: 'tag-analysis', x: 0, y: 0, w: 4, h: 6, config: { tagIds: ['1'] } }],
    });
    expect(layout.availableWidgets.value.map((def) => def.id)).toContain('tag-analysis');

    await layout.addWidgets({ widgetIds: ['tag-analysis'] });
    await layout.saveWidgetConfigDirect({ id: 'tag-analysis-2', config: { tagIds: ['2'] } });

    expect(lastPatchedWidgets().map(({ id, config }: PlacedDashboardWidget) => ({ id, config }))).toEqual([
      { id: 'tag-analysis', config: { tagIds: ['1'] } },
      { id: 'tag-analysis-2', config: { tagIds: ['2'] } },
    ]);

    await layout.removeWidget({ id: 'tag-analysis' });
    expect(lastPatchedWidgets().map(({ id }: PlacedDashboardWidget) => id)).toEqual(['tag-analysis-2']);
  });

  it('offers a single-instance widget only while it is not on the dashboard', async () => {
    const layout = await loadLayout();

    expect(layout.availableWidgets.value.map((def) => def.id)).not.toContain('taxes');
  });

  it('saves density and placement as undoable steps', async () => {
    const layout = await loadLayout();

    await layout.setDensity({ density: 'tight' });
    await layout.setFreePlacement({ freePlacement: true });
    expect(patchAsync.mock.calls.at(-1)![0].dashboard).toMatchObject({ density: 'tight', freePlacement: true });

    await layout.undo();
    expect(layout.freePlacement.value).toBe(false);
    expect(layout.density.value).toBe('tight');
  });
});

describe('useDashboardLayout.clearUndo', () => {
  beforeEach(() => {
    patchAsync.mockReset();
    patchAsync.mockImplementation(savePatchToCache);
  });

  it('forgets the undo history and keeps the saved layout', async () => {
    const layout = await loadLayout();
    await layout.removeWidget({ id: 'taxes' });

    layout.clearUndo();

    expect(layout.canUndo.value).toBe(false);
    expect(layout.layout.value.map(({ widgetId }) => widgetId)).toEqual(['net-worth']);
  });
});
