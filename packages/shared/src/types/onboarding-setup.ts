export const SETUP_GOALS = ['track', 'budget', 'save', 'debt', 'invest'] as const;
export const SETUP_HOLDINGS = [
  'bank',
  'credit',
  'loans',
  'invest',
  'property',
  'vehicle',
  'venture',
  'business',
] as const;
export const SETUP_TAG_SETS = ['priority', 'travel', 'business'] as const;

export type SetupGoal = (typeof SETUP_GOALS)[number];
export type SetupHolding = (typeof SETUP_HOLDINGS)[number];
export type SetupTagSet = (typeof SETUP_TAG_SETS)[number];

/** An empty list is a skipped question: it leaves that area as seeded. */
export interface SetupAnswers {
  goals: SetupGoal[];
  holdings: SetupHolding[];
  tagSets: SetupTagSet[];
}

export interface SetupSidebarVisibility {
  loans: boolean;
  investments: boolean;
  venture: boolean;
  assets: boolean;
  vehicles: boolean;
}

/** Translated names of what the setup can add, so the onboarding preview shows the real ones. */
export interface SetupCatalog {
  /** Seeded main categories, plus `business`, which only the setup adds. */
  categories: { key: string; name: string; color: string }[];
  tagSets: Record<SetupTagSet, { key: string; name: string; color: string; icon: string }[]>;
}
