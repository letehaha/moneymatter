import { PLANNED_MATCH_WINDOW_DAYS, type TransactionModel } from '@bt/shared/types';
import { addDays, differenceInCalendarDays, isBefore } from 'date-fns';

/** True once no incoming bank transaction can still merge into the plan. */
export const isPlanMatchWindowExpired = ({ time }: { time: Date | string }): boolean =>
  isBefore(addDays(new Date(time), PLANNED_MATCH_WINDOW_DAYS), new Date());

/** Calendar days between the plan's date and today, counting whole day boundaries. */
export const planExpiredDays = ({ time }: { time: Date | string }): number =>
  differenceInCalendarDays(new Date(), new Date(time));

export const getPlanTitle = ({
  plan,
  categoriesMap,
  fallback,
}: {
  plan: Pick<TransactionModel, 'note' | 'categoryId'>;
  categoriesMap: Record<string, { name: string } | undefined>;
  fallback: string;
}): string => plan.note?.trim() || categoriesMap[plan.categoryId]?.name || fallback;
