import { addUtcDays } from '@services/budget-plans/date-ranges';

/** A signed balance change on a local `yyyy-MM-dd` day, in the account's minor units. */
export interface ForecastItem {
  day: string;
  minor: number;
}

export const eachDay = ({ from, to }: { from: string; to: string }): string[] => {
  const days: string[] = [];
  for (let day = from; day <= to; day = addUtcDays({ date: day, days: 1 })) days.push(day);
  return days;
};

/** Pending money can't move today or earlier: today's balance is what the user has right now. */
const pendingDay = ({ day, today }: { day: string; today: string }) =>
  day > today ? day : addUtcDays({ date: today, days: 1 });

/**
 * End-of-day balance for each of `days`. `anchor` is the balance right now: posted rows dated
 * after a day are taken back off it, pending items up to a day are added on.
 */
export const forecastDailyBalances = ({
  anchor,
  today,
  days,
  posted,
  pending,
}: {
  anchor: number;
  today: string;
  days: string[];
  /** Changes `anchor` already includes, at least every one dated on or after `days[0]`. */
  posted: ForecastItem[];
  pending: ForecastItem[];
}): number[] => {
  const first = days[0];
  if (first === undefined) return [];

  const deltaByDay = new Map<string, number>();
  const addDelta = ({ day, minor }: ForecastItem) => deltaByDay.set(day, (deltaByDay.get(day) ?? 0) + minor);

  let balance = anchor;
  for (const item of posted) {
    if (item.day < first) continue;
    balance -= item.minor;
    addDelta(item);
  }
  for (const item of pending) {
    const day = pendingDay({ day: item.day, today });
    if (day < first) balance += item.minor;
    else addDelta({ day, minor: item.minor });
  }

  return days.map((day) => (balance += deltaByDay.get(day) ?? 0));
};

/**
 * The first day after `today`, up to `until`, where the end-of-day balance drops from zero or more
 * to below zero with a pending expense that day, which is blamed as the largest one. Null when the
 * balance is already negative today or no such day exists.
 */
export const findFirstNegativeDay = <T extends ForecastItem>({
  anchor,
  today,
  until,
  posted,
  pending,
}: {
  anchor: number;
  today: string;
  until: string;
  posted: ForecastItem[];
  pending: T[];
}): { day: string; balance: number; cause: T } | null => {
  const days = eachDay({ from: today, to: until });
  const balances = forecastDailyBalances({ anchor, today, days, posted, pending });
  if ((balances[0] ?? 0) < 0) return null;

  for (let index = 1; index < days.length; index += 1) {
    const balance = balances[index]!;
    if (balance >= 0 || balances[index - 1]! < 0) continue;

    const day = days[index]!;
    const [cause] = pending
      .filter((item) => item.minor < 0 && pendingDay({ day: item.day, today }) === day)
      .toSorted((a, b) => a.minor - b.minor);
    if (cause) return { day, balance, cause };
  }
  return null;
};
