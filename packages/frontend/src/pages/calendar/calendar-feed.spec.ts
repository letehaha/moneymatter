import { describe, expect, it } from 'vitest';

import { buildFeedDayKeys, buildFeedRanges } from './calendar-feed';

describe('buildFeedRanges', () => {
  it("covers each month's whole grid weeks from the anchor's month on", () => {
    expect(buildFeedRanges({ anchorKey: '2026-12-21', monthCount: 2, weekStartsOn: 1 })).toEqual([
      { fromKey: '2026-11-30', toKey: '2027-01-03', monthEndKey: '2026-12-31' },
      { fromKey: '2026-12-28', toKey: '2027-01-31', monthEndKey: '2027-01-31' },
    ]);
  });
});

describe('buildFeedDayKeys', () => {
  it('starts on the anchor and lists later busy days once, up to the loaded end', () => {
    const busyDayKeys = ['2026-12-25', '2026-12-20', '2026-12-25', '2027-01-02', '2027-01-10', '2026-12-21'];

    expect(buildFeedDayKeys({ anchorKey: '2026-12-21', loadedToKey: null, busyDayKeys })).toEqual([]);
    expect(buildFeedDayKeys({ anchorKey: '2026-12-21', loadedToKey: '2027-01-03', busyDayKeys })).toEqual([
      '2026-12-21',
      '2026-12-25',
      '2027-01-02',
    ]);
  });
});
