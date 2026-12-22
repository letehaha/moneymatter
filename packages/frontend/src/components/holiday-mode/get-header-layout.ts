const FULL_MIN_WIDTH = 560;
// What the header needs to fit every button plus both compact holiday buttons.
const MIN_WIDTHS = {
  mobile: { withoutAddLabel: 306, withAddLabel: 340 },
  desktop: { withoutAddLabel: 374, withAddLabel: 416 },
};

/** `tight` is `compact` without the "Add" label. */
export type HolidayHeaderLayout = 'hidden' | 'tight' | 'compact' | 'full';

export const getHeaderLayout = ({
  barWidth,
  isMobileView,
}: {
  barWidth: number;
  isMobileView: boolean;
}): HolidayHeaderLayout => {
  const { withoutAddLabel, withAddLabel } = isMobileView ? MIN_WIDTHS.mobile : MIN_WIDTHS.desktop;

  if (barWidth >= FULL_MIN_WIDTH) return 'full';
  if (barWidth >= withAddLabel) return 'compact';
  return barWidth >= withoutAddLabel ? 'tight' : 'hidden';
};
