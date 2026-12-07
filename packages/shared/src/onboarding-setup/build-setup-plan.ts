import type { SetupAnswers, SetupSidebarVisibility, SetupTagSet } from '../types/onboarding-setup';

export interface SetupWidget {
  widgetId: string;
  colSpan?: number;
  rowSpan?: number;
  tagSets?: SetupTagSet[];
}

export interface SetupPlan {
  /** Seeded categories to delete: `parentKey` is null for a main category. */
  removeCategories: { parentKey: string | null; key: string }[];
  addBusinessCategory: boolean;
  /** Null when the tags question was skipped. */
  tagSets: SetupTagSet[] | null;
  sidebar: SetupSidebarVisibility | null;
  widgets: SetupWidget[] | null;
}

/**
 * The seeded dashboard, as span-only entries the dashboard places first-fit, so balance trend
 * and latest records take the top row. Answers only add widgets after these.
 */
export const SETUP_BASE_WIDGETS: SetupWidget[] = [
  { widgetId: 'balance-trend', colSpan: 2 },
  { widgetId: 'latest-records', rowSpan: 2 },
  { widgetId: 'subscriptions-overview' },
  { widgetId: 'spending-categories' },
];

const buildWidgets = ({ goals, holdings, tagSets }: SetupAnswers): SetupWidget[] | null => {
  const added = [
    ...(goals.includes('track') ? ['cash-flow'] : []),
    ...(goals.includes('budget') ? ['spending-pace', 'budget'] : []),
    ...(goals.includes('save') ? ['goals'] : []),
    ...(goals.includes('invest') || goals.includes('debt') ? ['net-worth', 'assets-liabilities'] : []),
    ...(holdings.includes('credit') ? ['credit-utilization'] : []),
  ].map((widgetId): SetupWidget => ({ widgetId }));

  // Need/want/must gets a tag analysis of its own; the other sets share a second one.
  const otherTagSets = tagSets.filter((set) => set !== 'priority');
  if (tagSets.includes('priority')) added.push({ widgetId: 'tag-analysis', tagSets: ['priority'] });
  if (otherTagSets.length) added.push({ widgetId: 'tag-analysis', tagSets: otherTagSets });

  return added.length ? [...SETUP_BASE_WIDGETS, ...added] : null;
};

/** Every skipped question leaves its area exactly as seeded. */
export function buildSetupPlan({ answers }: { answers: SetupAnswers }): SetupPlan {
  const { goals, holdings, tagSets } = answers;
  const removeCategories: SetupPlan['removeCategories'] = [];
  const removeUnless = ({ keep, parentKey, key }: { keep: boolean; parentKey: string | null; key: string }) => {
    if (!keep) removeCategories.push({ parentKey, key });
  };

  const hasLoans = holdings.includes('loans') || goals.includes('debt');

  if (holdings.length) {
    removeUnless({ keep: holdings.includes('vehicle'), parentKey: null, key: 'vehicle' });
    removeUnless({ keep: hasLoans, parentKey: 'housing', key: 'mortgage' });
    removeUnless({ keep: hasLoans, parentKey: 'financial-expenses', key: 'loan-interests' });
  }

  const sidebar = holdings.length
    ? {
        loans: hasLoans,
        investments: holdings.includes('invest') || goals.includes('invest'),
        venture: holdings.includes('venture'),
        assets: holdings.includes('property'),
        vehicles: holdings.includes('vehicle'),
      }
    : null;

  return {
    removeCategories,
    addBusinessCategory: holdings.includes('business'),
    tagSets: tagSets.length ? tagSets : null,
    sidebar,
    widgets: buildWidgets(answers),
  };
}
