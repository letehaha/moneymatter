import {
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_WEEKEND_SHIFTS,
  type SubscriptionRecurrence,
} from '../types/subscriptions';

/**
 * The one place that turns a subscription's schedule into dates, so the backend and the
 * frontend agree and a preset and its custom twin give identical dates. Dependency-free
 * because both import it.
 *
 * The schedule is flat columns (frequency, step, anchor days, weekend shift). A scheduler
 * that needs richer patterns (nth weekday, 3+ days a month) is better served by one JSON
 * rule config, like Actual Budget's RRULE-based one, than by adding more columns.
 */

export interface RecurrenceStep {
  unit: SUBSCRIPTION_INTERVAL_UNITS;
  count: number;
}

export type PresetFrequency = Exclude<SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_FREQUENCIES.custom>;

/** Presets that repeat by one fixed step; semi-monthly pays on two days of the month instead. */
type StepPresetFrequency = Exclude<PresetFrequency, SUBSCRIPTION_FREQUENCIES.semiMonthly>;

const PRESET_STEPS: Record<StepPresetFrequency, RecurrenceStep> = {
  [SUBSCRIPTION_FREQUENCIES.weekly]: { unit: SUBSCRIPTION_INTERVAL_UNITS.week, count: 1 },
  [SUBSCRIPTION_FREQUENCIES.biweekly]: { unit: SUBSCRIPTION_INTERVAL_UNITS.week, count: 2 },
  [SUBSCRIPTION_FREQUENCIES.monthly]: { unit: SUBSCRIPTION_INTERVAL_UNITS.month, count: 1 },
  [SUBSCRIPTION_FREQUENCIES.quarterly]: { unit: SUBSCRIPTION_INTERVAL_UNITS.month, count: 3 },
  [SUBSCRIPTION_FREQUENCIES.semiAnnual]: { unit: SUBSCRIPTION_INTERVAL_UNITS.month, count: 6 },
  [SUBSCRIPTION_FREQUENCIES.annual]: { unit: SUBSCRIPTION_INTERVAL_UNITS.year, count: 1 },
};

const DAYS_PER_WEEK = 7;
const MONTHS_PER_YEAR = 12;

/** A schedule's recurrence fields; the step pair may be omitted for a preset. */
export type RecurrenceInput = Pick<SubscriptionRecurrence, 'frequency'> &
  Partial<Pick<SubscriptionRecurrence, 'intervalUnit' | 'intervalCount'>>;

/**
 * The step a schedule repeats by. Throws for `custom` without a complete step, and for
 * semi-monthly, which has no single step.
 */
export const resolveRecurrenceStep = ({ frequency, intervalUnit, intervalCount }: RecurrenceInput): RecurrenceStep => {
  if (frequency !== SUBSCRIPTION_FREQUENCIES.custom) {
    const step = PRESET_STEPS[frequency as StepPresetFrequency];
    if (!step) throw new Error(`Unknown subscription frequency: ${frequency}`);
    return step;
  }
  if (!intervalUnit || !intervalCount) {
    throw new Error('A custom subscription frequency needs intervalUnit and intervalCount');
  }
  return { unit: intervalUnit, count: intervalCount };
};

/**
 * Comparable size of a step: days for day/week steps, months for month/year steps.
 * Only steps of the same family compare, which is what preset folding needs.
 */
const stepKey = ({ unit, count }: RecurrenceStep): string =>
  unit === SUBSCRIPTION_INTERVAL_UNITS.day || unit === SUBSCRIPTION_INTERVAL_UNITS.week
    ? `days:${unit === SUBSCRIPTION_INTERVAL_UNITS.week ? count * DAYS_PER_WEEK : count}`
    : `months:${unit === SUBSCRIPTION_INTERVAL_UNITS.year ? count * MONTHS_PER_YEAR : count}`;

const PRESET_BY_STEP_KEY = new Map(
  (Object.entries(PRESET_STEPS) as [StepPresetFrequency, RecurrenceStep][]).map(([frequency, step]) => [
    stepKey(step),
    frequency,
  ]),
);

/**
 * The triple to store: a custom step equal to a preset becomes that preset (week×1 and
 * day×7 → weekly, month×12 → annual), and a preset never carries a step. A custom
 * frequency without a complete step is returned unchanged for validation to refuse.
 */
export const normalizeRecurrence = ({
  frequency,
  intervalUnit,
  intervalCount,
}: RecurrenceInput): SubscriptionRecurrence => {
  if (frequency !== SUBSCRIPTION_FREQUENCIES.custom) {
    return { frequency, intervalUnit: null, intervalCount: null };
  }
  if (!intervalUnit || !intervalCount) {
    return { frequency, intervalUnit: intervalUnit ?? null, intervalCount: intervalCount ?? null };
  }
  const preset = PRESET_BY_STEP_KEY.get(stepKey({ unit: intervalUnit, count: intervalCount }));
  if (preset) return { frequency: preset, intervalUnit: null, intervalCount: null };
  return { frequency, intervalUnit, intervalCount };
};

const MS_PER_DAY = 86_400_000;

const daysInUtcMonth = ({ year, month }: { year: number; month: number }): number =>
  new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/**
 * `date` advanced by one step, in UTC, keeping the time of day. Day and week steps add
 * days. Month and year steps add months; the day of month is `anchorDay` when given (so a
 * schedule clamped to Apr 30 returns to the 31st), else the date's own day, either way
 * clamped to the target month's length.
 */
export const addRecurrenceStep = ({
  date,
  step,
  anchorDay,
}: {
  date: Date;
  step: RecurrenceStep;
  anchorDay?: number | null;
}): Date => {
  if (step.unit === SUBSCRIPTION_INTERVAL_UNITS.day || step.unit === SUBSCRIPTION_INTERVAL_UNITS.week) {
    const days = step.unit === SUBSCRIPTION_INTERVAL_UNITS.week ? step.count * DAYS_PER_WEEK : step.count;
    return new Date(date.getTime() + days * MS_PER_DAY);
  }

  const months = step.unit === SUBSCRIPTION_INTERVAL_UNITS.year ? step.count * MONTHS_PER_YEAR : step.count;
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const year = target.getUTCFullYear();
  const month = target.getUTCMonth();
  const day = Math.min(anchorDay ?? date.getUTCDate(), daysInUtcMonth({ year, month }));

  return new Date(
    Date.UTC(
      year,
      month,
      day,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
};

/** A schedule as the date engine reads it. */
export type ScheduleRule = RecurrenceInput & {
  /** Day of month that month and year steps return to; for semi-monthly, one of its two days. */
  anchorDay?: number | null;
  /** The other day of a semi-monthly schedule. */
  secondAnchorDay?: number | null;
  weekendShift?: SUBSCRIPTION_WEEKEND_SHIFTS | null;
};

/** Days apart the two semi-monthly days must be, both within the month and across its end. */
export const SEMI_MONTHLY_MIN_GAP_DAYS = 10;

/**
 * Whether two days of month are far enough apart for a semi-monthly schedule. Both gaps
 * are measured in February, where days past 28 clamp to the 28th.
 */
export const validateSemiMonthlyDays = ({
  anchorDay,
  secondAnchorDay,
}: {
  anchorDay: number;
  secondAnchorDay: number;
}): boolean => {
  const smaller = Math.min(anchorDay, secondAnchorDay, 28);
  const larger = Math.min(Math.max(anchorDay, secondAnchorDay), 28);
  return larger - smaller >= SEMI_MONTHLY_MIN_GAP_DAYS && smaller + 28 - larger >= SEMI_MONTHLY_MIN_GAP_DAYS;
};

const parseDay = (date: string): Date => new Date(`${date.slice(0, 10)}T00:00:00Z`);
const formatDay = (date: Date): string => date.toISOString().slice(0, 10);
const addDays = ({ date, days }: { date: string; days: number }): string =>
  formatDay(new Date(parseDay(date).getTime() + days * MS_PER_DAY));

const semiMonthlyDays = ({ anchorDay, secondAnchorDay }: ScheduleRule): [number, number] => {
  if (!anchorDay || !secondAnchorDay) throw new Error('A semi-monthly schedule needs anchorDay and secondAnchorDay');
  return anchorDay < secondAnchorDay ? [anchorDay, secondAnchorDay] : [secondAnchorDay, anchorDay];
};

/**
 * The schedule date after `date` (`YYYY-MM-DD`), before any weekend move. A step
 * schedule without `anchorDay` keeps `date`'s own day of month.
 */
export const nextNominalDate = ({ rule, date }: { rule: ScheduleRule; date: string }): string => {
  if (rule.frequency !== SUBSCRIPTION_FREQUENCIES.semiMonthly) {
    return formatDay(
      addRecurrenceStep({ date: parseDay(date), step: resolveRecurrenceStep(rule), anchorDay: rule.anchorDay }),
    );
  }
  const days = semiMonthlyDays(rule);
  const start = parseDay(date);
  const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  for (const monthOffset of [0, 1]) {
    for (const day of days) {
      const candidate = formatDay(
        addRecurrenceStep({
          date: monthStart,
          step: { unit: SUBSCRIPTION_INTERVAL_UNITS.month, count: monthOffset },
          anchorDay: day,
        }),
      );
      if (candidate > date) return candidate;
    }
  }
  throw new Error(`No semi-monthly date after ${date}`);
};

/** The first schedule date on or after `date`: `date` itself for a step schedule, the next of the two days for semi-monthly. */
export const nominalDateOnOrAfter = ({ rule, date }: { rule: ScheduleRule; date: string }): string => {
  if (rule.frequency !== SUBSCRIPTION_FREQUENCIES.semiMonthly) return date;
  return nextNominalDate({ rule, date: addDays({ date, days: -1 }) });
};

/** Anchor day that means the last day of every month. */
export const LAST_DAY_OF_MONTH = 31;

/** Whether `anchorDay` describes `date`: its own day of month, or 31 when `date` ends its month. */
export const anchorDayFitsDate = ({ anchorDay, date }: { anchorDay: number; date: string }): boolean => {
  const day = parseDay(date);
  const monthLength = daysInUtcMonth({ year: day.getUTCFullYear(), month: day.getUTCMonth() });
  return anchorDay === day.getUTCDate() || (anchorDay === LAST_DAY_OF_MONTH && day.getUTCDate() === monthLength);
};

const SATURDAY = 6;
const SUNDAY = 0;

/** `date` moved off a weekend: to the Friday before or the Monday after. Unchanged without a shift. */
export const shiftOffWeekend = ({
  date,
  shift,
}: {
  date: string;
  shift?: SUBSCRIPTION_WEEKEND_SHIFTS | null;
}): string => {
  if (!shift) return date;
  const day = parseDay(date);
  const weekday = day.getUTCDay();
  if (weekday !== SATURDAY && weekday !== SUNDAY) return date;
  let offset: number;
  if (shift === SUBSCRIPTION_WEEKEND_SHIFTS.before) {
    offset = weekday === SATURDAY ? -1 : -2;
  } else {
    offset = weekday === SATURDAY ? 2 : 1;
  }
  return formatDay(new Date(day.getTime() + offset * MS_PER_DAY));
};

export interface ScheduledDate {
  /** The schedule date before the weekend move or a move by hand. */
  nominal: string;
  /** The date the payment falls due. */
  dueDate: string;
}

/** The occurrence a schedule falls due on at or after `date` (semi-monthly snaps to its next day). */
export const occurrenceOnOrAfter = ({ rule, date }: { rule: ScheduleRule; date: string }): ScheduledDate => {
  const nominal = nominalDateOnOrAfter({ rule, date });
  return { nominal, dueDate: shiftOffWeekend({ date: nominal, shift: rule.weekendShift }) };
};

/**
 * The occurrence after the one at `nominal` whose due date lands after `after`. Steps
 * from the nominal date, never from a moved one, so a moved date can't drag the schedule.
 * Two schedule dates moved onto the same day (a short step over a weekend) count once.
 */
export const nextScheduledDate = ({
  rule,
  nominal,
  after,
}: {
  rule: ScheduleRule;
  nominal: string;
  after: string;
}): ScheduledDate => {
  // A payment moved earlier still covers every date that shares its planned day.
  const planned = shiftOffWeekend({ date: nominal, shift: rule.weekendShift });
  const last = planned > after ? planned : after;
  let next = nominal;
  let dueDate: string;
  do {
    next = nextNominalDate({ rule, date: next });
    dueDate = shiftOffWeekend({ date: next, shift: rule.weekendShift });
  } while (dueDate <= last);
  return { nominal: next, dueDate };
};

/**
 * The payment left open after the schedule's days change: the first one after the last `settled`
 * payment, but never before `dueDate`, so a schedule restarted later isn't pulled back.
 */
export const nextOpenOccurrence = ({
  rule,
  dueDate,
  settled,
}: {
  rule: ScheduleRule;
  dueDate: string;
  settled?: ScheduledDate | null;
}): ScheduledDate => {
  const first = occurrenceOnOrAfter({ rule, date: dueDate });
  if (!settled) return first;
  const following = nextScheduledDate({ rule, nominal: settled.nominal, after: settled.dueDate });
  return following.nominal > first.nominal ? following : first;
};

export interface PeriodMoveWindow {
  /** The date the schedule itself gives the payment, weekend move included. */
  planned: string;
  /** The due date of the payment after this one. */
  next: string;
  /** First and last day the payment may move to, inclusive. `min > max` means no day is free. */
  min: string;
  max: string;
}

/**
 * Where the open payment at `nominal` may be moved by hand: from today on, after the previous
 * payment and before the next one. Periods are ordered by due date, so a move past a neighbour
 * would make the schedule skip or repeat a payment.
 */
export const periodMoveWindow = ({
  rule,
  nominal,
  today,
  previousDueDate,
  endDate,
}: {
  rule: ScheduleRule;
  nominal: string;
  today: string;
  previousDueDate?: string | null;
  endDate?: string | null;
}): PeriodMoveWindow => {
  const planned = shiftOffWeekend({ date: nominal, shift: rule.weekendShift });
  const next = nextScheduledDate({ rule, nominal, after: planned }).dueDate;
  const afterPrevious = previousDueDate ? addDays({ date: previousDueDate, days: 1 }) : today;
  const beforeNext = addDays({ date: next, days: -1 });
  return {
    planned,
    next,
    min: afterPrevious > today ? afterPrevious : today,
    max: endDate && endDate < beforeNext ? endDate : beforeNext,
  };
};

/** Whether the payment may land on `date`. Its planned date always qualifies, a past one included, so a move can be undone. */
export const isPeriodMoveAllowed = ({
  window: { planned, min, max },
  date,
}: {
  window: PeriodMoveWindow;
  date: string;
}): boolean => date === planned || (date >= min && date <= max);

/**
 * Every occurrence from `origin` on, in date order: `origin` itself for a step schedule,
 * the next of its two days for semi-monthly. A step schedule without `anchorDay` returns
 * to `origin`'s day of month. Pass `originDueDate` when the payment at `origin` is due on
 * another day than the schedule gives, as after a move by hand. Infinite: the caller stops.
 */
export function* scheduledDates({
  rule,
  origin,
  originDueDate,
}: {
  rule: ScheduleRule;
  origin: string;
  originDueDate?: string;
}): Generator<ScheduledDate> {
  const anchored =
    rule.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly
      ? rule
      : { ...rule, anchorDay: rule.anchorDay ?? parseDay(origin).getUTCDate() };
  let current: ScheduledDate = originDueDate
    ? { nominal: origin, dueDate: originDueDate }
    : occurrenceOnOrAfter({ rule: anchored, date: origin });
  for (;;) {
    yield current;
    current = nextScheduledDate({ rule: anchored, nominal: current.nominal, after: current.dueDate });
  }
}
