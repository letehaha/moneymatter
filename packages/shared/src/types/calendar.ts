import type { EntityLogoFields } from './entity-logo';
import type { RecordId } from './record-id';
import { TAG_REMINDER_FREQUENCIES, type TagReminderType } from './tags';

/**
 * How far ahead `GET /accounts/low-balance-forecast` looks. Plans and recurring payments rarely
 * cover all income, so a longer forecast drifts below zero for most users.
 */
export const LOW_BALANCE_FORECAST_HORIZON_DAYS = 14;

/** Longest range `GET /calendar/balance-forecast` accepts. */
export const MAX_BALANCE_FORECAST_RANGE_DAYS = 366;

/** How many years past today `GET /calendar/balance-forecast` accepts as `to`. */
export const MAX_BALANCE_FORECAST_YEARS_AHEAD = 5;

export interface BalanceForecastDay {
  /** `yyyy-MM-dd` in the user's timezone. */
  date: string;
  /** End-of-day balance, decimal. */
  balance: number;
}

/**
 * `GET /calendar/balance-forecast`: the account's own currency for one account, the base currency for several.
 * `days` is empty when there is no account to sum: the user has none, or all of them are in `excludedAccountIds`.
 */
export interface BalanceForecastResponse {
  currencyCode: string;
  days: BalanceForecastDay[];
  /** Accounts left out of a multi-account total because no exchange rate converts them. */
  excludedAccountIds: RecordId[];
}

export type ForecastItemSource =
  | { kind: 'planned'; transactionId: RecordId }
  | { kind: 'recurring'; subscriptionId: RecordId };

/** One entry of `GET /accounts/low-balance-forecast`: the first day the account's balance goes below zero. */
export interface LowBalanceForecastEntry {
  accountId: RecordId;
  /** `yyyy-MM-dd` in the user's timezone. */
  date: string;
  /** End-of-day balance on `date`, decimal, in `currencyCode`. */
  balance: number;
  currencyCode: string;
  causedBy: ForecastItemSource & {
    /** The plan's note or category, the subscription's name; null when a plan has neither. */
    name: string | null;
    /** Signed decimal in the account's currency: negative for an expense. */
    amount: number;
  };
}

/** Longest range `GET /calendar/events` accepts. */
export const MAX_CALENDAR_EVENTS_RANGE_DAYS = 366;

/** What the calendar can draw; each can be switched off in its settings. */
export const CALENDAR_LAYERS = [
  'pastTransactions',
  'recurringPayments',
  'plannedPayments',
  'expectedBalance',
  'lowBalanceWarnings',
  'goalDeadlines',
  'trackers',
  'reminders',
] as const;
export type CalendarLayer = (typeof CALENDAR_LAYERS)[number];

/** Persisted in user settings; an unset layer is shown. */
export type CalendarLayersConfig = Partial<Record<CalendarLayer, boolean>>;

export const CALENDAR_EVENT_KINDS = {
  goalDeadline: 'goalDeadline',
  tracker: 'tracker',
  reminder: 'reminder',
} as const;

interface CalendarEventDates {
  /** `yyyy-MM-dd` in the user's timezone; may fall before the requested range. */
  startDate: string;
  /** `yyyy-MM-dd` in the user's timezone, inclusive; may fall after the requested range. */
  endDate: string;
}

export interface CalendarGoalDeadlineEvent extends CalendarEventDates, EntityLogoFields {
  kind: typeof CALENDAR_EVENT_KINDS.goalDeadline;
  goalId: RecordId;
  name: string;
  /** Saved share of the target, floored; null while the goal's progress can't be computed. */
  percent: number | null;
}

export interface CalendarTrackerEvent extends CalendarEventDates, EntityLogoFields {
  kind: typeof CALENDAR_EVENT_KINDS.tracker;
  trackerId: RecordId;
  name: string;
}

/** Tag reminder frequencies the calendar draws checks for. */
export const CALENDAR_REMINDER_FREQUENCIES = [
  TAG_REMINDER_FREQUENCIES.weekly,
  TAG_REMINDER_FREQUENCIES.monthly,
  TAG_REMINDER_FREQUENCIES.quarterly,
  TAG_REMINDER_FREQUENCIES.yearly,
] as const;
export type CalendarReminderFrequency = (typeof CALENDAR_REMINDER_FREQUENCIES)[number];

/** One scheduled check of a weekly, monthly, quarterly or yearly tag reminder, from the day it was created. */
export interface CalendarReminderEvent extends CalendarEventDates {
  kind: typeof CALENDAR_EVENT_KINDS.reminder;
  reminderId: RecordId;
  reminderType: TagReminderType;
  frequency: CalendarReminderFrequency;
  tagId: RecordId;
  tagName: string;
  tagColor: string;
}

export type CalendarEvent = CalendarGoalDeadlineEvent | CalendarTrackerEvent | CalendarReminderEvent;

/** `GET /calendar/events`: every event overlapping the range, ordered by start date, then kind and id. */
export interface CalendarEventsResponse {
  events: CalendarEvent[];
}
