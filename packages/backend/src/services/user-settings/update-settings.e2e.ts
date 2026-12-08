import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import { DEFAULT_SETTINGS, SettingsSchema } from '@models/user-settings.model';
import * as helpers from '@tests/helpers';

const withTypeIds = <T extends { widgetId: string }>(widgets: T[]) =>
  widgets.map((widget) => ({ ...widget, id: widget.widgetId }));

describe('Update user settings', () => {
  it('returns the seeded defaults before any update', async () => {
    const settings = await helpers.getUserSettings({ raw: true });

    expect(settings).toStrictEqual({ ...DEFAULT_SETTINGS, incomeCategoryIds: [expect.any(String)] });
  });

  it('updates empty settings and returns new value right away', async () => {
    const newSettings: SettingsSchema = {
      locale: 'en',
    };

    const updatedUserSettings = await helpers.updateUserSettings({
      raw: true,
      settings: newSettings,
    });

    expect(updatedUserSettings).toMatchObject(newSettings);
    expect(await helpers.getUserSettings({ raw: true })).toMatchObject(newSettings);

    const overridingSettings: SettingsSchema = { locale: 'uk' };

    const overridden = await helpers.updateUserSettings({
      raw: true,
      settings: overridingSettings,
    });

    expect(overridden).toMatchObject(overridingSettings);
    expect(await helpers.getUserSettings({ raw: true })).toMatchObject(overridingSettings);
  });

  it('stores a timezone under its canonical name and rejects an unknown one', async () => {
    const updated = await helpers.updateUserSettings({
      raw: true,
      settings: { locale: 'en', timezone: 'america/new_york' },
    });
    expect(updated.timezone).toBe('America/New_York');

    const invalid = await helpers.updateUserSettings({ settings: { locale: 'en', timezone: 'Mars/Olympus' } });
    expect(invalid.statusCode).toBe(ERROR_CODES.ValidationError);
    expect((await helpers.getUserSettings({ raw: true })).timezone).toBe('America/New_York');
  });

  it('saves every accepted widget config shape', async () => {
    const newSettings: SettingsSchema = {
      locale: 'en',
      dashboard: {
        widgets: [
          { widgetId: 'subscriptions-overview', colSpan: 1, rowSpan: 1, config: { type: 'subscription' } },
          { widgetId: 'balance-trend', colSpan: 2, rowSpan: 1 },
          { widgetId: 'balance-trend', colSpan: 2, rowSpan: 1, config: { spikesEnabled: false } },
          {
            widgetId: 'balance-trend',
            colSpan: 2,
            rowSpan: 1,
            config: { spikesEnabled: true, spikePercentThreshold: 10, someOtherKey: 'value' },
          },
          {
            widgetId: 'some-other-widget',
            colSpan: 1,
            rowSpan: 1,
            config: { customKey: 'any-value', anotherKey: 42 },
          },
        ],
      },
    };

    const updatedSettings = await helpers.updateUserSettings({
      raw: true,
      settings: newSettings,
    });

    expect(updatedSettings).toMatchObject(newSettings);
    expect(updatedSettings.dashboard?.widgets[1]?.config).toBeUndefined();

    const fetchedSettings = await helpers.getUserSettings({ raw: true });
    const expectedIds = [
      'subscriptions-overview',
      'balance-trend',
      'balance-trend-2',
      'balance-trend-3',
      'some-other-widget',
    ];
    expect(fetchedSettings.dashboard!.widgets).toStrictEqual(
      newSettings.dashboard!.widgets.map((widget, index) => ({ ...widget, id: expectedIds[index] })),
    );
    expect(fetchedSettings.dashboard?.widgets[1]?.config).toBeUndefined();
  });

  describe('dashboard grid positions', () => {
    it('saves grid positions with and without legacy spans', async () => {
      const widgets = [
        { widgetId: 'balance-trend', x: 0, y: 0, w: 12, h: 6 },
        { widgetId: 'latest-records', x: 9, y: 6, w: 3, h: 2, config: { limit: 5 } },
        { widgetId: 'taxes', colSpan: 1, rowSpan: 2 },
      ];

      await helpers.updateUserSettings({ raw: true, settings: { locale: 'en', dashboard: { widgets } } });

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard!.widgets).toStrictEqual(withTypeIds(widgets));
    });

    it('replaces a span-only layout with a reordered grid layout', async () => {
      await helpers.updateUserSettings({
        raw: true,
        settings: {
          locale: 'en',
          dashboard: {
            widgets: [
              { widgetId: 'balance-trend', colSpan: 2, rowSpan: 1, config: { spikesEnabled: false } },
              { widgetId: 'latest-records', colSpan: 1, rowSpan: 2 },
            ],
          },
        },
      });

      const gridWidgets = [
        { widgetId: 'latest-records', x: 0, y: 0, w: 4, h: 12 },
        { widgetId: 'balance-trend', x: 4, y: 0, w: 8, h: 6, config: { spikesEnabled: false } },
      ];
      await helpers.updateUserSettings({ raw: true, settings: { locale: 'en', dashboard: { widgets: gridWidgets } } });

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard!.widgets).toStrictEqual(withTypeIds(gridWidgets));
    });

    it('rejects positions outside the 12-column grid', async () => {
      const invalidPositions: Record<string, number>[] = [
        { x: 12, y: 0, w: 1, h: 1 },
        { x: 8, y: 0, w: 5, h: 1 },
        { x: 0, y: 0, w: 13, h: 1 },
        { x: 0, y: -1, w: 1, h: 1 },
        { x: 0, y: 0, w: 1, h: 0 },
        { x: 0, y: 0, w: 1.5, h: 1 },
      ];

      for (const position of invalidPositions) {
        const res = await helpers.updateUserSettings({
          settings: { locale: 'en', dashboard: { widgets: [{ widgetId: 'balance-trend', ...position }] } },
        });

        expect({ position, statusCode: res.statusCode }).toStrictEqual({ position, statusCode: 422 });
      }

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard).toBeUndefined();
    });

    it('patches density and free placement, and keeps them on a widgets-only patch', async () => {
      const widgets = [{ widgetId: 'balance-trend', x: 0, y: 0, w: 12, h: 6 }];
      await helpers.patchUserSettings({
        raw: true,
        patch: { dashboard: { widgets, density: 'tight', freePlacement: true } },
      });

      const movedWidgets = [{ widgetId: 'balance-trend', x: 0, y: 3, w: 6, h: 4 }];
      await helpers.patchUserSettings({ raw: true, patch: { dashboard: { widgets: movedWidgets } } });

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard).toStrictEqual({
        widgets: withTypeIds(movedWidgets),
        density: 'tight',
        freePlacement: true,
      });
    });

    it('rejects an unknown density or a non-boolean free placement', async () => {
      const invalidDashboards: Record<string, unknown>[] = [{ density: 'cozy' }, { freePlacement: 'yes' }];

      for (const dashboard of invalidDashboards) {
        const res = await helpers.patchUserSettings({ patch: { dashboard: { widgets: [], ...dashboard } } });

        expect({ dashboard, statusCode: res.statusCode }).toStrictEqual({ dashboard, statusCode: 422 });
      }

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard).toBeUndefined();
    });

    it('keeps stored grid positions when a widget is patched with spans only', async () => {
      await helpers.patchUserSettings({
        raw: true,
        patch: {
          dashboard: {
            widgets: [
              { widgetId: 'balance-trend', x: 0, y: 0, w: 8, h: 6 },
              { widgetId: 'latest-records', x: 8, y: 0, w: 4, h: 12 },
            ],
          },
        },
      });

      const patched = await helpers.patchUserSettings({
        raw: true,
        patch: {
          dashboard: {
            widgets: [
              { widgetId: 'latest-records', colSpan: 1, rowSpan: 2 },
              { widgetId: 'balance-trend', colSpan: 2, rowSpan: 1, config: { spikesEnabled: false } },
            ],
          },
        },
      });

      const expectedWidgets = withTypeIds([
        { widgetId: 'latest-records', colSpan: 1, rowSpan: 2, x: 8, y: 0, w: 4, h: 12 },
        { widgetId: 'balance-trend', colSpan: 2, rowSpan: 1, config: { spikesEnabled: false }, x: 0, y: 0, w: 8, h: 6 },
      ]);
      expect(patched.dashboard!.widgets).toStrictEqual(expectedWidgets);

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard!.widgets).toStrictEqual(expectedWidgets);
    });

    it('leaves a span-only widget missing from the stored layout without a grid position', async () => {
      await helpers.updateUserSettings({
        raw: true,
        settings: { locale: 'en', dashboard: { widgets: [{ widgetId: 'balance-trend', x: 0, y: 0, w: 12, h: 6 }] } },
      });

      await helpers.updateUserSettings({
        raw: true,
        settings: {
          locale: 'en',
          dashboard: {
            widgets: [
              { widgetId: 'balance-trend', colSpan: 3, rowSpan: 1 },
              { widgetId: 'taxes', colSpan: 1, rowSpan: 1 },
            ],
          },
        },
      });

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard!.widgets).toStrictEqual(
        withTypeIds([
          { widgetId: 'balance-trend', colSpan: 3, rowSpan: 1, x: 0, y: 0, w: 12, h: 6 },
          { widgetId: 'taxes', colSpan: 1, rowSpan: 1 },
        ]),
      );
    });

    it('keeps the ids and positions of repeated widgets saved without ids, in order of their type', async () => {
      await helpers.patchUserSettings({
        raw: true,
        patch: {
          dashboard: {
            widgets: [
              { widgetId: 'tag-analysis', id: 'tag-analysis', x: 0, y: 0, w: 4, h: 6, config: { tagIds: ['1'] } },
              { widgetId: 'balance-trend', id: 'balance-trend', x: 4, y: 0, w: 8, h: 6 },
              { widgetId: 'tag-analysis', id: 'tag-analysis-2', x: 0, y: 6, w: 6, h: 6, config: { tagIds: ['2'] } },
            ],
          },
        },
      });

      const patched = await helpers.patchUserSettings({
        raw: true,
        patch: {
          dashboard: {
            widgets: [
              { widgetId: 'balance-trend', colSpan: 2, rowSpan: 1 },
              { widgetId: 'tag-analysis', colSpan: 1, rowSpan: 1, config: { tagIds: ['1'], title: 'Priorities' } },
              { widgetId: 'tag-analysis', colSpan: 1, rowSpan: 1, config: { tagIds: ['2'] } },
              { widgetId: 'tag-analysis', colSpan: 1, rowSpan: 1 },
            ],
          },
        },
      });

      expect(patched.dashboard!.widgets).toStrictEqual([
        { widgetId: 'balance-trend', id: 'balance-trend', colSpan: 2, rowSpan: 1, x: 4, y: 0, w: 8, h: 6 },
        {
          widgetId: 'tag-analysis',
          id: 'tag-analysis',
          colSpan: 1,
          rowSpan: 1,
          config: { tagIds: ['1'], title: 'Priorities' },
          x: 0,
          y: 0,
          w: 4,
          h: 6,
        },
        {
          widgetId: 'tag-analysis',
          id: 'tag-analysis-2',
          colSpan: 1,
          rowSpan: 1,
          config: { tagIds: ['2'] },
          x: 0,
          y: 6,
          w: 6,
          h: 6,
        },
        { widgetId: 'tag-analysis', id: 'tag-analysis-3', colSpan: 1, rowSpan: 1 },
      ]);
    });

    it('does not reuse a stored id that a widget in the same save already carries', async () => {
      await helpers.patchUserSettings({
        raw: true,
        patch: {
          dashboard: {
            widgets: [
              { widgetId: 'tag-analysis', id: 'tag-analysis', x: 0, y: 0, w: 4, h: 6 },
              { widgetId: 'tag-analysis', id: 'tag-analysis-2', x: 4, y: 0, w: 4, h: 6 },
            ],
          },
        },
      });

      const patched = await helpers.patchUserSettings({
        raw: true,
        patch: {
          dashboard: {
            widgets: [
              { widgetId: 'tag-analysis', id: 'tag-analysis-2', x: 4, y: 0, w: 4, h: 6 },
              { widgetId: 'tag-analysis', x: 0, y: 0, w: 4, h: 6 },
            ],
          },
        },
      });

      expect(patched.dashboard!.widgets.map((widget) => widget.id)).toStrictEqual(['tag-analysis-2', 'tag-analysis']);
    });

    it('rejects two widgets with the same id', async () => {
      const res = await helpers.patchUserSettings({
        patch: {
          dashboard: {
            widgets: [
              { widgetId: 'tag-analysis', id: 'tag-analysis', x: 0, y: 0, w: 4, h: 6 },
              { widgetId: 'tag-analysis', id: 'tag-analysis', x: 4, y: 0, w: 4, h: 6 },
            ],
          },
        },
      });

      expect(res.statusCode).toBe(422);
      expect((await helpers.getUserSettings({ raw: true })).dashboard).toBeUndefined();
    });

    it('rejects a partial grid position', async () => {
      const partialPositions: Record<string, number>[] = [
        { x: 3 },
        { x: 0, y: 0 },
        { y: 0, h: 4 },
        { x: 0, y: 0, w: 4 },
      ];

      for (const position of partialPositions) {
        const res = await helpers.patchUserSettings({
          patch: { dashboard: { widgets: [{ widgetId: 'balance-trend', ...position }] } },
        });

        expect({ position, statusCode: res.statusCode }).toStrictEqual({ position, statusCode: 422 });
      }

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard).toBeUndefined();
    });
  });

  describe('spike detection config in dashboard widgets', () => {
    it('saves widget with valid spike detection config', async () => {
      const newSettings: SettingsSchema = {
        locale: 'en',
        dashboard: {
          widgets: [
            {
              widgetId: 'balance-trend',
              colSpan: 2,
              rowSpan: 1,
              config: {
                spikesEnabled: true,
                spikePercentThreshold: 5,
                spikeAbsoluteThreshold: 1000,
                spikeMaxCount: 15,
              },
            },
          ],
        },
      };

      const updatedSettings = await helpers.updateUserSettings({
        raw: true,
        settings: newSettings,
      });

      expect(updatedSettings).toMatchObject(newSettings);

      // Verify persistence
      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard?.widgets[0]?.config).toStrictEqual({
        spikesEnabled: true,
        spikePercentThreshold: 5,
        spikeAbsoluteThreshold: 1000,
        spikeMaxCount: 15,
      });
    });

    it('saves widget with boundary spike config values', async () => {
      const newSettings: SettingsSchema = {
        locale: 'en',
        dashboard: {
          widgets: [
            {
              widgetId: 'balance-trend',
              colSpan: 2,
              rowSpan: 1,
              config: {
                spikePercentThreshold: 1,
                spikeAbsoluteThreshold: 1,
                spikeMaxCount: 1,
              },
            },
          ],
        },
      };

      const updatedSettings = await helpers.updateUserSettings({
        raw: true,
        settings: newSettings,
      });

      expect(updatedSettings).toMatchObject(newSettings);

      // Also test upper boundaries
      const upperSettings: SettingsSchema = {
        locale: 'en',
        dashboard: {
          widgets: [
            {
              widgetId: 'balance-trend',
              colSpan: 2,
              rowSpan: 1,
              config: {
                spikePercentThreshold: 50,
                spikeAbsoluteThreshold: 10000,
                spikeMaxCount: 20,
              },
            },
          ],
        },
      };

      const upperResult = await helpers.updateUserSettings({
        raw: true,
        settings: upperSettings,
      });

      expect(upperResult).toMatchObject(upperSettings);
    });

    it('rejects out-of-range spike config values', async () => {
      const invalidConfigs: Record<string, unknown>[] = [
        { spikePercentThreshold: 0 },
        { spikePercentThreshold: 51 },
        { spikeAbsoluteThreshold: 10001 },
        { spikeMaxCount: 5.5 },
        { spikeMaxCount: 21 },
      ];

      for (const config of invalidConfigs) {
        const res = await helpers.updateUserSettings({
          settings: {
            locale: 'en',
            dashboard: {
              widgets: [{ widgetId: 'balance-trend', colSpan: 2, rowSpan: 1, config }],
            },
          },
        });

        expect({ config, statusCode: res.statusCode }).toStrictEqual({ config, statusCode: 422 });
      }

      const fetched = await helpers.getUserSettings({ raw: true });
      expect(fetched.dashboard).toBeUndefined();
    });
  });
});
