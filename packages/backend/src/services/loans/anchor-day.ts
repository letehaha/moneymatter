/**
 * Single home for the loan "calendar day" definition. `isOnOrAfterAnchorDay` is
 * the canonical pre/post-anchor rule, on the UTC calendar day so the
 * classification never depends on the server's timezone.
 */

/** UTC calendar day of `date` as `yyyy-MM-dd` — exactly what SQL `DATE("time")` yields in a UTC database. */
export const utcDayKey = ({ date }: { date: Date | string }): string => new Date(date).toISOString().slice(0, 10);

/**
 * Whether `time` falls on or after the loan's balance anchor day (inclusive
 * boundary — the anchor snapshot is the outstanding *before* that day's
 * payments, so same-day legs still count).
 */
export const isOnOrAfterAnchorDay = ({
  time,
  anchorDate,
}: {
  time: Date | string;
  /** yyyy-MM-dd inclusive boundary. */
  anchorDate: string;
}): boolean => utcDayKey({ date: time }) >= anchorDate;
