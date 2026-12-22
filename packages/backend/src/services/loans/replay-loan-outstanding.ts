import { Money } from '@common/types/money';
import { isOnOrAfterAnchorDay, utcDayKey } from '@services/loans/anchor-day';

/**
 * Replay a loan's post-anchor payment legs into a per-day outstanding-balance
 * series: the anchor snapshot followed by one cumulative end-of-day point per
 * calendar day that has legs. Both the native-currency history endpoint and the
 * base-currency Balances rebuild run the same walk — `pickAmount` selects which
 * amount (nominal vs. ref) each leg contributes, and `openingBalance` is the
 * matching anchor snapshot; everything else about the walk is identical, so the
 * two currencies can never disagree on day grouping, ordering, or the zero floor.
 *
 * Legs are grouped by UTC calendar day (`utcDayKey`), the same day
 * `isOnOrAfterAnchorDay` classifies them by. A leg that classifies before the anchor is folded onto the anchor day, so no point ever
 * lands ahead of the series start; `replayLoanHistory` relies on this to fold
 * legs dated before the loan's start date onto the start-date row.
 *
 * Balances are stored negative (liability); income legs add toward zero. A batch
 * that overshoots the owed amount would push the balance positive (credit), but a
 * loan never carries credit, so each running balance is floored at zero.
 */
export const replayLoanOutstanding = <TLeg extends { time: Date | string }>({
  legs,
  anchorDate,
  openingBalance,
  decimals,
  pickAmount,
}: {
  legs: TLeg[];
  /** yyyy-MM-dd inclusive boundary; the opening balance is the outstanding before this day's payments. */
  anchorDate: string;
  openingBalance: Money;
  /** Decimals of the currency the opening balance and the picked amounts are in (loan currency for native, base currency for base). */
  decimals: number;
  /** Amount this leg contributes to the outstanding — `amount` for native currency, `refAmount` for base. */
  pickAmount: ({ leg }: { leg: TLeg }) => Money;
}): { date: string; balance: Money }[] => {
  const minorByDay = new Map<string, number>();
  for (const leg of legs) {
    const legDay = utcDayKey({ date: leg.time });
    const day = legDay < anchorDate ? anchorDate : legDay;
    minorByDay.set(day, (minorByDay.get(day) ?? 0) + pickAmount({ leg }).toMinorUnits({ decimals }));
  }

  // Anchor point first (same-day payments fold in — the boundary is inclusive),
  // then one cumulative point per later day with legs.
  const series: { date: string; balance: Money }[] = [];
  const toBalance = (minor: number) => Money.fromMinorUnits({ value: minor, decimals });
  let runningMinor: number = openingBalance.toMinorUnits({ decimals });
  if (!minorByDay.has(anchorDate)) {
    series.push({ date: anchorDate, balance: toBalance(runningMinor) });
  }
  for (const day of [...minorByDay.keys()].toSorted()) {
    runningMinor = Math.min(0, runningMinor + minorByDay.get(day)!);
    series.push({ date: day, balance: toBalance(runningMinor) });
  }

  return series;
};

/**
 * Post-anchor walk plus a rebuild back to `startDate`: pre-anchor day X reads the opening
 * minus every pre-anchor leg dated after X. Legs on/before `startDate` fold onto its row.
 */
export const replayLoanHistory = <TLeg extends { time: Date | string }>({
  legs,
  anchorDate,
  startDate,
  openingBalance,
  decimals,
  pickAmount,
}: {
  legs: TLeg[];
  /** yyyy-MM-dd inclusive boundary; the opening balance is the outstanding before this day's payments. */
  anchorDate: string;
  /** yyyy-MM-dd origination date: the first pre-anchor row. Ignored unless before `anchorDate` and pre-anchor legs exist. */
  startDate: string;
  openingBalance: Money;
  decimals: number;
  pickAmount: ({ leg }: { leg: TLeg }) => Money;
}): { date: string; balance: Money }[] => {
  const postLegs = legs.filter((leg) => isOnOrAfterAnchorDay({ time: leg.time, anchorDate }));
  const preLegs = legs.filter((leg) => !isOnOrAfterAnchorDay({ time: leg.time, anchorDate }));

  const post = replayLoanOutstanding({ legs: postLegs, anchorDate, openingBalance, decimals, pickAmount });
  if (startDate >= anchorDate || preLegs.length === 0) return post;

  const preTotalMinor = preLegs.reduce((sum, leg) => sum + pickAmount({ leg }).toMinorUnits({ decimals }), 0);
  const pre = replayLoanOutstanding({
    legs: preLegs,
    anchorDate: startDate,
    openingBalance: Money.fromMinorUnits({
      value: openingBalance.toMinorUnits({ decimals }) - preTotalMinor,
      decimals,
    }),
    decimals,
    pickAmount,
  });

  return [...pre, ...post];
};
