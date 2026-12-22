import { describe, expect, it } from 'vitest';

import { buildFeedDayKeys, buildFeedRanges, getLoadedWindow } from './calendar-feed';

describe('buildFeedRanges', () => {
  it("covers each month's whole grid weeks from the anchor's month on", () => {
    expect(buildFeedRanges({ anchorKey: '2026-12-21', monthCount: 2, weekStartsOn: 1 })).toEqual([
      { fromKey: '2026-11-30', toKey: '2027-01-03', monthEndKey: '2026-12-31' },
      { fromKey: '2026-12-28', toKey: '2027-01-31', monthEndKey: '2027-01-31' },
    ]);
    expect(buildFeedRanges({ anchorKey: '2026-12-21', monthsBefore: 1, monthCount: 1, weekStartsOn: 1 })).toEqual([
      { fromKey: '2026-10-26', toKey: '2026-12-06', monthEndKey: '2026-11-30' },
      { fromKey: '2026-11-30', toKey: '2027-01-03', monthEndKey: '2026-12-31' },
    ]);
  });
});

describe('buildFeedDayKeys', () => {
  it('lists busy days once within the loaded range, always including the anchor', () => {
    const busyDayKeys = [
      '2026-12-25',
      '2026-12-20',
      '2026-12-25',
      '2027-01-02',
      '2027-01-03',
      '2027-01-10',
      '2026-11-01',
      '2026-11-30',
    ];
    const anchorKey = '2026-12-21';

    expect(buildFeedDayKeys({ anchorKey, loadedFromKey: anchorKey, loadedToKey: null, busyDayKeys })).toEqual([]);
    expect(buildFeedDayKeys({ anchorKey, loadedFromKey: anchorKey, loadedToKey: '2027-01-03', busyDayKeys })).toEqual([
      '2026-12-21',
      '2026-12-25',
      '2027-01-02',
      '2027-01-03',
    ]);
    expect(
      buildFeedDayKeys({ anchorKey, loadedFromKey: '2026-11-30', loadedToKey: '2027-01-03', busyDayKeys }),
    ).toEqual(['2026-11-30', '2026-12-20', '2026-12-21', '2026-12-25', '2027-01-02', '2027-01-03']);
  });
});

describe('getLoadedWindow', () => {
  it("spans the unbroken run of loaded months around the anchor's month, once that month loads", () => {
    expect(getLoadedWindow({ loaded: [true, true, true, false, true], anchorIndex: 3 })).toEqual({ start: 3, end: 3 });
    expect(getLoadedWindow({ loaded: [true, false, true, true, false], anchorIndex: 3 })).toEqual({ start: 2, end: 4 });
    expect(getLoadedWindow({ loaded: [false, false, false, true], anchorIndex: 3 })).toEqual({ start: 3, end: 4 });
    expect(getLoadedWindow({ loaded: [true, true, true, true, true], anchorIndex: 3 })).toEqual({ start: 0, end: 5 });
  });
});
