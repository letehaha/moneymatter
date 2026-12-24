import type { UserSettingsSchema } from '@/api/user-settings';
import type { Tone } from '@/pages/auth/components/tones';
import type {
  SetupAnswers,
  SetupHolding,
  SidebarNavConfig,
  SidebarNavPageId,
  SidebarSectionsConfig,
} from '@bt/shared/types';

export type FeatureSlideId =
  | 'dashboard'
  | 'transactions'
  | 'organize'
  | 'budgets'
  | 'goals'
  | 'subscriptions'
  | 'investments'
  | 'loans'
  | 'net-worth'
  | 'fire'
  | 'ai'
  | 'optimizations';

/** The sidebar entries the onboarding setup hides when the user said they don't need the feature. */
interface SidebarArea {
  nav: SidebarNavPageId[];
  sections: (keyof SidebarSectionsConfig)[];
}

export interface FeatureSlide {
  id: FeatureSlideId;
  tone: Tone;
  isRelevant: (params: { answers: SetupAnswers }) => boolean;
  sidebar?: SidebarArea;
  /** The description mentions bank linking, so the slide also has a `descriptionWithoutBanks`. */
  mentionsBankLinking?: boolean;
}

const always = () => true;
const never = () => false;
const ASSET_HOLDINGS: SetupHolding[] = ['property', 'vehicle', 'venture'];

export const FEATURE_SLIDES: FeatureSlide[] = [
  { id: 'dashboard', tone: 'purple', isRelevant: always },
  { id: 'transactions', tone: 'blue', isRelevant: always, mentionsBankLinking: true },
  { id: 'organize', tone: 'orange', isRelevant: always },
  { id: 'budgets', tone: 'orange', isRelevant: ({ answers: { goals } }) => goals.includes('budget') },
  { id: 'goals', tone: 'green', isRelevant: ({ answers: { goals } }) => goals.includes('save') },
  { id: 'subscriptions', tone: 'pink', isRelevant: never },
  {
    id: 'investments',
    tone: 'green',
    isRelevant: ({ answers: { goals, holdings } }) => goals.includes('invest') || holdings.includes('invest'),
    sidebar: { nav: ['investments'], sections: ['portfolios'] },
  },
  {
    id: 'loans',
    tone: 'red',
    isRelevant: ({ answers: { goals, holdings } }) => goals.includes('debt') || holdings.includes('loans'),
    sidebar: { nav: ['loans'], sections: ['loans'] },
  },
  {
    id: 'net-worth',
    tone: 'teal',
    isRelevant: ({ answers: { holdings } }) => ASSET_HOLDINGS.some((holding) => holdings.includes(holding)),
    sidebar: { nav: ['venture'], sections: ['assets', 'vehicles', 'ventures'] },
  },
  {
    id: 'fire',
    tone: 'yellow',
    isRelevant: ({ answers: { goals } }) => goals.includes('save') || goals.includes('invest'),
  },
  { id: 'ai', tone: 'purple', isRelevant: never },
  { id: 'optimizations', tone: 'blue', isRelevant: never },
];

/** Slides that match the setup answers come first; the rest keep their order after them. */
export const buildTourSlides = ({ answers }: { answers: SetupAnswers | null }): FeatureSlide[] => {
  if (!answers) return FEATURE_SLIDES;
  const relevant = FEATURE_SLIDES.filter((slide) => slide.isRelevant({ answers }));
  return [...relevant, ...FEATURE_SLIDES.filter((slide) => !relevant.includes(slide))];
};

export const slideDescriptionKey = ({ slide, hideBankLinking }: { slide: FeatureSlide; hideBankLinking: boolean }) =>
  `featureTour.slides.${slide.id}.${hideBankLinking && slide.mentionsBankLinking ? 'descriptionWithoutBanks' : 'description'}`;

/** Hidden only when every entry of the area is off, so a partly shown area gets no "Turn on". */
export const isSidebarAreaHidden = ({
  area,
  settings,
}: {
  area: SidebarArea;
  settings: Pick<UserSettingsSchema, 'sidebarNav' | 'sidebarSections'> | undefined;
}): boolean =>
  [
    ...area.nav.map((key) => settings?.sidebarNav?.[key]),
    ...area.sections.map((key) => settings?.sidebarSections?.[key]),
  ].every((visible) => visible === false);

export const sidebarAreaPatch = ({ area, visible }: { area: SidebarArea; visible: boolean }) => ({
  sidebarNav: Object.fromEntries(area.nav.map((key) => [key, visible])) as SidebarNavConfig,
  sidebarSections: Object.fromEntries(area.sections.map((key) => [key, visible])) as Partial<SidebarSectionsConfig>,
});
