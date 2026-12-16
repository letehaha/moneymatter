import { describe, expect, it } from 'vitest';

import { readIncludeRecurring, readScheduledFlags, readWidgetConfigFlag } from './use-include-planned-config';

describe('readWidgetConfigFlag', () => {
  it('falls back to the default when the key is absent', () => {
    expect(readWidgetConfigFlag({ config: undefined, key: 'showReached', defaultValue: false })).toBe(false);
    expect(readWidgetConfigFlag({ config: {}, key: 'showTrend', defaultValue: true })).toBe(true);
  });

  it('returns the stored boolean over the default', () => {
    expect(readWidgetConfigFlag({ config: { showReached: true }, key: 'showReached', defaultValue: false })).toBe(true);
    expect(readWidgetConfigFlag({ config: { showTrend: false }, key: 'showTrend', defaultValue: true })).toBe(false);
  });
});

describe('readIncludeRecurring', () => {
  it('falls back to the default when nothing is stored', () => {
    expect(readIncludeRecurring({ config: undefined, defaultValue: false })).toBe(false);
    expect(readIncludeRecurring({ config: {}, defaultValue: true })).toBe(true);
  });

  it('reads the legacy includeScheduled flag, string forms included', () => {
    expect(readIncludeRecurring({ config: { includeScheduled: false }, defaultValue: true })).toBe(false);
    expect(readIncludeRecurring({ config: { includeScheduled: 'false' }, defaultValue: true })).toBe(false);
    expect(readIncludeRecurring({ config: { includeScheduled: 'true' }, defaultValue: false })).toBe(true);
  });

  it('prefers includeRecurring over the legacy flag', () => {
    expect(
      readIncludeRecurring({ config: { includeRecurring: true, includeScheduled: 'false' }, defaultValue: false }),
    ).toBe(true);
    expect(
      readIncludeRecurring({ config: { includeRecurring: false, includeScheduled: true }, defaultValue: true }),
    ).toBe(false);
  });
});

describe('readScheduledFlags', () => {
  const defaults = { plannedDefault: true, recurringDefault: false };

  it('reads the widget config with the given defaults', () => {
    expect(readScheduledFlags({ config: undefined, isForcedGlobally: false, ...defaults })).toEqual({
      includePlanned: true,
      includeRecurring: false,
    });
    expect(
      readScheduledFlags({
        config: { includePlanned: false, includeRecurring: true },
        isForcedGlobally: false,
        ...defaults,
      }),
    ).toEqual({ includePlanned: false, includeRecurring: true });
  });

  it('turns both on when forced globally, whatever the widget stores', () => {
    expect(
      readScheduledFlags({
        config: { includePlanned: false, includeRecurring: false },
        isForcedGlobally: true,
        ...defaults,
      }),
    ).toEqual({ includePlanned: true, includeRecurring: true });
  });
});
