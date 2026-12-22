import {
  BudgetPlanCarryPolicy,
  BudgetPlanPeriod,
  BudgetPlanPeriodView,
  BudgetPlanPeriodViewLine,
} from '@bt/shared/types';
import { toUtcDateString } from '@common/utils/date';
import {
  createRootCategoryResolver,
  expandCategoryIdsWithDescendants,
  getAncestorIds,
} from '@services/categories/category-hierarchy';

import { covers, toRange } from '../date-ranges';
import { AssignmentAmounts, resolveAssigned } from './resolve-assigned';

export interface FoldCategory {
  id: string;
  parentId: string | null;
}

export interface FoldPeriod {
  id: string;
  /** 'yyyy-MM-dd', inclusive. */
  startDate: string;
  /** 'yyyy-MM-dd', exclusive. */
  endDate: string;
  carryReset: boolean;
  note: string | null;
}

export interface FoldLine {
  id: string;
  name: string;
  sortOrder: number;
  activeFrom: string;
  activeUntil: string | null;
}

export interface FoldLineCategory {
  lineId: string;
  categoryId: string;
  fromDate: string;
  untilDate: string | null;
}

export interface FoldAssignment extends AssignmentAmounts {
  periodId: string;
  lineId: string;
}

export interface FoldActivityRow {
  periodId: string;
  /** `null` for an uncategorised transaction: it only reaches the pool. */
  categoryId: string | null;
  activity: number;
}

/** A period view before the pool: `uncovered` is what no line holds, split by sign. */
export type FoldedPeriodViewLine = Omit<
  BudgetPlanPeriodViewLine,
  'goal' | 'groupId' | 'poolAssigned' | 'pace' | 'note'
>;

export type FoldedPeriodView = Omit<BudgetPlanPeriodView, 'pool' | 'goals' | 'coverage' | 'lines' | 'groups'> & {
  lines: FoldedPeriodViewLine[];
  uncovered: { income: number; spending: number };
};

const carriedInto = ({
  policy,
  previous,
  reset,
}: {
  policy: BudgetPlanCarryPolicy;
  previous: number;
  reset: boolean;
}): number => {
  if (reset || policy === 'none') return 0;
  if (policy === 'floor') return Math.max(0, previous);
  return previous;
};

export const toPlanPeriod = ({ period, today }: { period: FoldPeriod; today: string }): BudgetPlanPeriod => {
  const startDate = toUtcDateString(period.startDate);
  const endDate = toUtcDateString(period.endDate);
  return {
    id: period.id,
    startDate,
    endDate,
    carryReset: period.carryReset,
    note: period.note,
    isCurrent: covers({
      range: { from: startDate, until: endDate },
      start: today,
    }),
  };
};

/** The lines live at `start` and their membership rows in force then. */
export const periodMembership = ({
  lines,
  lineCategories,
  start,
}: {
  lines: FoldLine[];
  lineCategories: FoldLineCategory[];
  start: string;
}): { live: FoldLine[]; membership: FoldLineCategory[] } => {
  const live = lines.filter((item) =>
    covers({
      range: toRange({ from: item.activeFrom, until: item.activeUntil }),
      start,
    }),
  );
  const liveIds = new Set(live.map((item) => item.id));

  const membership = lineCategories.filter(
    (item) =>
      liveIds.has(item.lineId) &&
      covers({
        range: toRange({ from: item.fromDate, until: item.untilDate }),
        start,
      }),
  );

  return { live, membership };
};

/** Maps a category to the line holding it in one period, or `null`. */
export const lineOwnerResolver = ({
  membership,
  byId,
}: {
  membership: Pick<FoldLineCategory, 'lineId' | 'categoryId'>[];
  byId: Map<string, FoldCategory>;
}): ((categoryId: string | null) => string | null) => {
  // Ties on one membership category go to the smallest line id; nearest
  // ancestor wins across categories, which is what a re-parent needs.
  const holders = new Map<string, string>();
  for (const item of membership) {
    const held = holders.get(item.categoryId);
    if (held === undefined || item.lineId < held) holders.set(item.categoryId, item.lineId);
  }

  return (categoryId) => {
    if (categoryId === null) return null;
    for (const id of [categoryId, ...getAncestorIds({ categoryId, byId })]) {
      const owner = holders.get(id);
      if (owner !== undefined) return owner;
    }
    return null;
  };
};

/**
 * Maps a category no line holds to the root it shows under in `unbudgeted`, or `null` when it stays out.
 * `activity` must be the category's whole period total: its income offsets its own spending only,
 * never another category's under the same root.
 */
export const unbudgetedRootResolver = ({
  ignoredCategoryIds,
  categories,
  byId,
}: {
  ignoredCategoryIds: readonly string[];
  categories: FoldCategory[];
  byId: Map<string, FoldCategory>;
}): ((total: Pick<FoldActivityRow, 'categoryId' | 'activity'>) => string | null) => {
  const rootOf = createRootCategoryResolver({ byId });
  const ignored = new Set(expandCategoryIdsWithDescendants({ categoryIds: [...ignoredCategoryIds], categories, byId }));

  return ({ categoryId, activity }) =>
    categoryId === null || activity >= 0 || ignored.has(categoryId) ? null : rootOf(categoryId);
};

interface LineState {
  baseline: number;
  baselineSet: boolean;
  policy: BudgetPlanCarryPolicy;
  autoCover: boolean;
  previousAvailable: number;
}

/**
 * Pure: the whole plan from the epoch on, one view per stored period. Every
 * amount it returns is an integer count of minor units at the plan currency's decimals,
 * and none of the arithmetic depends on that scale; `Money` conversion happens at the service edge.
 */
export const foldPlan = ({
  plan,
  periods,
  lines,
  lineCategories,
  assignments,
  activityRows,
  categories,
  today,
  explicitFutureOnly = false,
}: {
  plan: { carryPolicy: BudgetPlanCarryPolicy; ignoredCategoryIds: readonly string[] };
  periods: FoldPeriod[];
  lines: FoldLine[];
  lineCategories: FoldLineCategory[];
  assignments: FoldAssignment[];
  activityRows: FoldActivityRow[];
  categories: FoldCategory[];
  today: string;
  /** Periods after today count only amounts written in them: a recurring baseline is a plan, not money set aside. */
  explicitFutureOnly?: boolean;
}): FoldedPeriodView[] => {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const unbudgetedRootOf = unbudgetedRootResolver({ ignoredCategoryIds: plan.ignoredCategoryIds, categories, byId });

  const rowByKey = new Map(assignments.map((row) => [`${row.periodId}:${row.lineId}`, row]));
  const activityByPeriod = new Map<string, FoldActivityRow[]>();
  for (const row of activityRows) {
    const bucket = activityByPeriod.get(row.periodId);
    if (bucket) bucket.push(row);
    else activityByPeriod.set(row.periodId, [row]);
  }

  const states = new Map<string, LineState>();

  return periods.map((source) => {
    const period = toPlanPeriod({ period: source, today });
    const start = period.startDate;
    const { live, membership } = periodMembership({ lines, lineCategories, start });
    const ownerOf = lineOwnerResolver({ membership, byId });

    const lineActivity = new Map<string, number>();
    const unbudgetedByRoot = new Map<string, number>();
    const uncovered = { income: 0, spending: 0 };
    for (const row of activityByPeriod.get(period.id) ?? []) {
      const owner = ownerOf(row.categoryId);

      if (owner !== null) {
        lineActivity.set(owner, (lineActivity.get(owner) ?? 0) + row.activity);
        continue;
      }
      if (row.activity >= 0) uncovered.income += row.activity;
      else uncovered.spending += row.activity;

      // Ignored categories still count in `uncovered`.
      const rootId = unbudgetedRootOf(row);
      if (rootId === null) continue;
      unbudgetedByRoot.set(rootId, (unbudgetedByRoot.get(rootId) ?? 0) + row.activity);
    }

    const viewLines = live.map((item): FoldedPeriodViewLine => {
      const state: LineState = states.get(item.id) ?? {
        baseline: 0,
        baselineSet: false,
        policy: plan.carryPolicy,
        autoCover: false,
        previousAvailable: 0,
      };
      const row = rowByKey.get(`${period.id}:${item.id}`);
      const resolved = resolveAssigned({ row, baseline: state.baseline });
      const { baseline, override, baselineSet } = resolved;
      const recurring = override === null && !baselineSet;
      const assigned = explicitFutureOnly && start > today && recurring ? 0 : resolved.assigned;

      state.baseline = baseline;
      if (baselineSet) state.baselineSet = true;
      if (row?.carryPolicy != null) state.policy = row.carryPolicy;
      if (row?.autoCover != null) state.autoCover = row.autoCover;

      const activity = lineActivity.get(item.id) ?? 0;
      const carriedIn = carriedInto({
        policy: state.policy,
        previous: state.previousAvailable,
        reset: period.carryReset,
      });
      const beforeCover = carriedIn + assigned + activity;
      // A period that has not started gets no cover: its spending is not final and would lower today's pool.
      const autoAssigned = state.autoCover && start <= today ? Math.max(0, -beforeCover) : 0;
      const available = beforeCover + autoAssigned;

      state.previousAvailable = available;
      states.set(item.id, state);

      return {
        lineId: item.id,
        name: item.name,
        sortOrder: item.sortOrder,
        categoryIds: membership.filter((entry) => entry.lineId === item.id).map((entry) => entry.categoryId),
        assigned,
        autoAssigned,
        autoCover: state.autoCover,
        assignedSource: override !== null ? 'override' : state.baselineSet ? 'baseline' : 'none',
        activity,
        carriedIn,
        available,
        carryPolicy: state.policy,
      };
    });

    return {
      period,
      header: viewLines.reduce(
        (totals, line) => ({
          totalAssigned: totals.totalAssigned + line.assigned + line.autoAssigned,
          totalActivity: totals.totalActivity + line.activity,
          totalAvailable: totals.totalAvailable + line.available,
          totalCarriedIn: totals.totalCarriedIn + line.carriedIn,
        }),
        {
          totalAssigned: 0,
          totalActivity: 0,
          totalAvailable: 0,
          totalCarriedIn: 0,
        },
      ),
      lines: viewLines,
      unbudgeted: [...unbudgetedByRoot.entries()]
        .map(([categoryId, activity]) => ({ categoryId, activity }))
        .toSorted((a, b) => a.categoryId.localeCompare(b.categoryId)),
      uncovered,
    };
  });
};
