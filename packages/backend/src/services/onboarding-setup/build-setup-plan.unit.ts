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

  it('keeps loan categories for the debt goal, while the sidebar follows the holdings alone', () => {
    const plan = buildSetupPlan({ answers: { ...SKIPPED, goals: ['debt'], holdings: ['bank'] } });

    expect(plan.removeCategories).not.toContainEqual({ parentKey: 'housing', key: 'mortgage' });
    expect(plan.removeCategories).toContainEqual({ parentKey: null, key: 'vehicle' });
    expect(plan.sidebar).toEqual({ loans: false, investments: false, venture: false, assets: false, vehicles: false });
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

  it('keeps the seeded layout when no answer adds a widget', () => {
    expect(buildSetupPlan({ answers: { ...SKIPPED, holdings: ['bank'] } }).widgets).toBeNull();
  });
});
