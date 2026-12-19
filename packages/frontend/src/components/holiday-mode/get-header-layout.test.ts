import { describe, expect, it } from 'vitest';

import { getHeaderLayout } from './get-header-layout';

describe('getHeaderLayout', () => {
  it.each([
    { barWidth: 288, isMobileView: true, expected: 'hidden' },
    { barWidth: 328, isMobileView: true, expected: 'tight' },
    { barWidth: 361, isMobileView: true, expected: 'compact' },
    { barWidth: 600, isMobileView: true, expected: 'full' },
    { barWidth: 360, isMobileView: false, expected: 'hidden' },
    { barWidth: 400, isMobileView: false, expected: 'tight' },
    // An 844px wide phone in landscape, next to the default sidebar.
    { barWidth: 496, isMobileView: false, expected: 'compact' },
    { barWidth: 560, isMobileView: false, expected: 'full' },
  ])('$barWidth px, mobile: $isMobileView -> $expected', ({ barWidth, isMobileView, expected }) => {
    expect(getHeaderLayout({ barWidth, isMobileView })).toBe(expected);
  });
});
