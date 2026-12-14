import { buildSetupPlan } from '@bt/shared/onboarding-setup/build-setup-plan';
import type { SetupAnswers } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';

const SKIPPED: SetupAnswers = { goals: [], holdings: [], tagSets: [] };
const BASE_WIDGETS = ['balance-trend', 'latest-records', 'subscriptions-overview', 'spending-categories'];

describe('buildSetupPlan', () => {
  it('changes nothing when every question is skipped', () => {
    expect(buildSetupPlan({ answers: SKIPPED })).toEqual({
      removeCategories: [],
      addBusinessCategory: false,
      tagSets: null,
      sidebar: null,
      widgets: null,
    });
  });

  it('keeps loan categories and shows loans and investments for the debt and invest goals', () => {
    const plan = buildSetupPlan({ answers: { ...SKIPPED, goals: ['debt', 'invest'], holdings: ['bank'] } });

    expect(plan.removeCategories).not.toContainEqual({ parentKey: 'housing', key: 'mortgage' });
    expect(plan.removeCategories).toContainEqual({ parentKey: null, key: 'vehicle' });
    expect(plan.sidebar).toEqual({ loans: true, investments: true, venture: false, assets: false, vehicles: false });
  });

  it('adds the Business category for a business holding', () => {
    const plan = buildSetupPlan({ answers: { ...SKIPPED, holdings: ['business', 'vehicle'] } });

    expect(plan.addBusinessCategory).toBe(true);
    expect(plan.removeCategories).not.toContainEqual({ parentKey: null, key: 'vehicle' });
  });

  it('only adds widgets after the seeded layout', () => {
    const plan = buildSetupPlan({
      answers: { goals: ['track', 'invest'], holdings: ['credit'], tagSets: ['priority'] },
    });

    expect(plan.widgets?.map((w) => w.widgetId)).toEqual([
      ...BASE_WIDGETS,
      'cash-flow',
      'net-worth',
      'assets-liabilities',
      'credit-utilization',
      'tag-analysis',
    ]);
  });

  it('gives need/want/must a tag analysis of its own, and the other sets a shared second one', () => {
    const plan = buildSetupPlan({ answers: { ...SKIPPED, tagSets: ['travel', 'priority', 'business'] } });

    expect(plan.widgets?.filter((w) => w.widgetId === 'tag-analysis')).toEqual([
      { widgetId: 'tag-analysis', tagSets: ['priority'] },
      { widgetId: 'tag-analysis', tagSets: ['travel', 'business'] },
    ]);
  });

  it('adds one shared tag analysis when need/want/must is not picked', () => {
    const plan = buildSetupPlan({ answers: { ...SKIPPED, tagSets: ['travel'] } });

    expect(plan.widgets?.filter((w) => w.widgetId === 'tag-analysis')).toEqual([
      { widgetId: 'tag-analysis', tagSets: ['travel'] },
    ]);
  });

  it('keeps the seeded layout when no answer adds a widget', () => {
    expect(buildSetupPlan({ answers: { ...SKIPPED, holdings: ['bank'] } }).widgets).toBeNull();
  });
});
