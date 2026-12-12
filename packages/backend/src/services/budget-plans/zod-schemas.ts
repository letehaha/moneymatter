import {
  BUDGET_ASSIGNMENT_SCOPES,
  BUDGET_PLAN_CADENCES,
  BUDGET_PLAN_CARRY_POLICIES,
  BUDGET_PLAN_NOTE_MAX_LENGTH,
  BUDGET_PLAN_TYPE_KEYS,
} from '@bt/shared/types';
import {
  boundedDecimalAmount,
  budgetPlanName,
  budgetSuggestionAnswers,
  dateBound,
  recordId,
  uniqueRecordIds,
} from '@common/lib/zod/custom-types';
import { z } from 'zod';

/**
 * Create body of `POST /budget-plans`. The field shape is what the MCP tool exposes as its input;
 * the strict schema below is what both callers parse with.
 */
export const createPlanBodyFields = {
  name: budgetPlanName(),
  type: z.enum(BUDGET_PLAN_TYPE_KEYS),
  cadence: z.enum(BUDGET_PLAN_CADENCES),
  intervalN: z.number().int().min(1).optional(),
  anchorDate: dateBound(),
  secondAnchorDay: z.number().int().min(1).max(31).optional(),
  epochDate: dateBound().optional(),
  accountIds: uniqueRecordIds({ min: 1 }),
  autoAttachAccounts: z.boolean().optional(),
  carryPolicy: z.enum(BUDGET_PLAN_CARRY_POLICIES).optional(),
  poolEnabled: z.boolean().optional(),
  includeExpectedRecurringIncome: z.boolean().optional(),
  withSuggestedLines: z.boolean().optional(),
  suggestionAnswers: budgetSuggestionAnswers().optional(),
};

export const createPlanBodySchema = z.strictObject(createPlanBodyFields);

/**
 * Patch body of `PATCH /budget-plans/:planId`. Cadence, anchor, epoch and type are immutable, so
 * sending one is a client bug and the strict schema refuses it.
 */
export const updatePlanBodyFields = {
  name: budgetPlanName().optional(),
  autoAttachAccounts: z.boolean().optional(),
  carryPolicy: z.enum(BUDGET_PLAN_CARRY_POLICIES).optional(),
  poolEnabled: z.boolean().optional(),
  includeExpectedRecurringIncome: z.boolean().optional(),
  zeroSum: z.boolean().optional(),
  expectedIncome: boundedDecimalAmount().nullable().optional(),
  ignoredCategoryIds: uniqueRecordIds({ max: 500 }).optional(),
};

export const updatePlanBodySchema = z.strictObject(updatePlanBodyFields);

/** Body of `POST /budget-plans/:planId/restore`; the body itself is optional. */
export const restorePlanBodyFields = { replace: z.boolean().optional() };

export const restorePlanBodySchema = z.strictObject(restorePlanBodyFields).optional();

/** Body of `PUT /budget-plans/:planId/accounts`. */
export const setPlanAccountsBodyFields = { accountIds: uniqueRecordIds() };

export const setPlanAccountsBodySchema = z.strictObject(setPlanAccountsBodyFields);

/** Body of `POST /budget-plans/:planId/groups`. */
export const createGroupBodyFields = { name: budgetPlanName() };

export const createGroupBodySchema = z.strictObject(createGroupBodyFields);

/** Body of `PATCH /budget-plans/:planId/groups/:groupId`. */
export const updateGroupBodyFields = { name: budgetPlanName() };

export const updateGroupBodySchema = z.strictObject(updateGroupBodyFields);

/** Body of `POST /budget-plans/:planId/lines`. */
export const createLineBodyFields = {
  name: budgetPlanName(),
  categoryIds: uniqueRecordIds({ min: 1 }),
  sortOrder: z.int32().optional(),
  groupId: recordId().nullable().optional(),
  activeFrom: dateBound().optional(),
};

export const createLineBodySchema = z.strictObject(createLineBodyFields);

/**
 * Patch body of `PATCH /budget-plans/:planId/lines/:lineId`. An empty `categoryIds` is not how a
 * line is emptied: archiving is.
 */
export const updateLineBodyFields = {
  name: budgetPlanName().optional(),
  sortOrder: z.int32().optional(),
  groupId: recordId().nullable().optional(),
  categoryIds: uniqueRecordIds({ min: 1 }).optional(),
  effectiveFrom: dateBound().optional(),
};

export const updateLineBodySchema = z
  .strictObject(updateLineBodyFields)
  .refine((body) => body.effectiveFrom === undefined || body.categoryIds !== undefined, {
    message: 'effectiveFrom can only be used together with categoryIds',
    path: ['effectiveFrom'],
  });

/** Body of `PUT /budget-plans/:planId/layout`. */
const setLayoutBodyFields = {
  groups: z.array(z.strictObject({ id: recordId(), lineIds: uniqueRecordIds() })),
  ungroupedLineIds: uniqueRecordIds(),
};

export const setLayoutBodySchema = z.strictObject(setLayoutBodyFields);

/** Body of `PUT /budget-plans/:planId/periods/:periodId/carry-reset`. */
export const setCarryResetBodySchema = z.strictObject({ reset: z.boolean() });

/** Body of the period and line note endpoints; `null` or a blank note clears it. */
export const setNoteBodySchema = z.strictObject({
  note: z.string().trim().max(BUDGET_PLAN_NOTE_MAX_LENGTH).nullable(),
});

/**
 * Body of `PUT /budget-plans/:planId/periods/:periodId/lines/:lineId/assignment`. `undefined` leaves
 * a field untouched, `null` clears it, so an empty body is the one thing that cannot be meant.
 */
export const setAssignmentBodyFields = {
  scope: z.enum(BUDGET_ASSIGNMENT_SCOPES),
  amount: boundedDecimalAmount().nullable().optional(),
  carryPolicy: z.enum(BUDGET_PLAN_CARRY_POLICIES).nullable().optional(),
  autoCover: z.boolean().optional(),
};

/** Body of `PUT /budget-plans/:planId/periods/:periodId/assignments`: this-period overrides, `null` clears one. */
export const setAssignmentsBodySchema = z.strictObject({
  assignments: z
    .array(z.strictObject({ lineId: recordId(), amount: boundedDecimalAmount().nullable() }))
    .min(1)
    .max(200)
    .refine((items) => new Set(items.map((item) => item.lineId)).size === items.length, {
      message: 'Each line can appear only once.',
    }),
});

export const setAssignmentBodySchema = z
  .strictObject(setAssignmentBodyFields)
  .refine((body) => body.amount !== undefined || body.carryPolicy !== undefined || body.autoCover !== undefined, {
    message: 'Provide amount, carryPolicy or autoCover.',
  });
