import { SETUP_BASE_WIDGETS, buildSetupPlan } from '@bt/shared/onboarding-setup/build-setup-plan';
import type { SetupAnswers, SetupSidebarVisibility, SetupTagSet } from '@bt/shared/types';

export type PreviewSection = 'portfolios' | 'ventures' | 'vehicles' | 'assets' | 'loans';
export type PreviewNavLink = 'loans' | 'investments' | 'venture';
export type PreviewFocus = 'all' | 'dashboard' | 'sidebar' | 'tags';

export interface PreviewState {
  widgets: { key: string; widgetId: string; colSpan: number; rowSpan: number; tagSets?: SetupTagSet[] }[];
  /** Optional sidebar sections, in sidebar order; bank accounts always show. */
  sections: PreviewSection[];
  navLinks: PreviewNavLink[];
  tagSets: SetupTagSet[];
  hasBusinessCategory: boolean;
  hasCreditCard: boolean;
}

const ALL_ON: SetupSidebarVisibility = { loans: true, investments: true, venture: true, assets: true, vehicles: true };
const NONE_ON: SetupSidebarVisibility = {
  loans: false,
  investments: false,
  venture: false,
  assets: false,
  vehicles: false,
};

/**
 * What the user gets for these answers, read off the same plan the setup applies. A skipped
 * question shows the seeded result only once the user is past it (`settled`), and nothing before.
 */
export function buildPreview({
  answers,
  settled,
}: {
  answers: SetupAnswers;
  settled: { holdings: boolean; tagSets: boolean };
}): PreviewState {
  const plan = buildSetupPlan({ answers });
  const sidebar = plan.sidebar ?? (settled.holdings ? ALL_ON : NONE_ON);

  const sections: PreviewSection[] = [
    ...(sidebar.investments ? (['portfolios'] as const) : []),
    ...(sidebar.venture ? (['ventures'] as const) : []),
    ...(sidebar.vehicles ? (['vehicles'] as const) : []),
    ...(sidebar.assets ? (['assets'] as const) : []),
    ...(sidebar.loans ? (['loans'] as const) : []),
  ];
  const navLinks: PreviewNavLink[] = [
    ...(sidebar.loans ? (['loans'] as const) : []),
    ...(sidebar.investments ? (['investments'] as const) : []),
    ...(sidebar.venture ? (['venture'] as const) : []),
  ];

  // Need/want/must gets a tag analysis of its own; the other sets share a second one.
  const tagGroups = [
    { key: 'tag-analysis', tagSets: answers.tagSets.filter((set) => set === 'priority') },
    { key: 'tag-analysis-more', tagSets: answers.tagSets.filter((set) => set !== 'priority') },
  ].filter((group) => group.tagSets.length);

  return {
    widgets: (plan.widgets ?? SETUP_BASE_WIDGETS).flatMap(({ widgetId, colSpan, rowSpan }) => {
      const widget = { key: widgetId, widgetId, colSpan: colSpan ?? 1, rowSpan: rowSpan ?? 1 };
      return widgetId === 'tag-analysis' ? tagGroups.map((group) => ({ ...widget, ...group })) : [widget];
    }),
    sections,
    navLinks,
    tagSets: plan.tagSets ?? (settled.tagSets ? ['priority'] : []),
    hasBusinessCategory: plan.addBusinessCategory,
    hasCreditCard: answers.holdings.includes('credit'),
  };
}

export interface CameraRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Scale and offset that fit `region` of the scene, centred, into a viewport. */
export const fitCamera = ({
  region,
  viewport,
  maxScale,
}: {
  region: CameraRect;
  viewport: { width: number; height: number };
  maxScale: number;
}) => {
  const scale = Math.min(viewport.width / region.w, viewport.height / region.h, maxScale);
  return {
    scale,
    x: (viewport.width - region.w * scale) / 2 - region.x * scale,
    y: (viewport.height - region.h * scale) / 2 - region.y * scale,
  };
};
