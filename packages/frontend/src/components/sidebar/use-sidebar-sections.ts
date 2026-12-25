import type { SidebarSectionsConfig } from '@bt/shared/types';
import { CarIcon, HandCoinsIcon, HouseIcon, RocketIcon, TrendingUpIcon } from '@lucide/vue';
import { uniq } from 'lodash-es';
import { type Component, computed } from 'vue';

import { useShownSidebarSettings } from './use-sidebar-editor';

export type SidebarSectionKey = keyof SidebarSectionsConfig;

/** Bank accounts is always visible, so it has no key here. */
export const SIDEBAR_SECTION_META: Record<SidebarSectionKey, { labelKey: string; icon: Component }> = {
  portfolios: { labelKey: 'sidebar.accountsView.portfolios', icon: TrendingUpIcon },
  ventures: { labelKey: 'sidebar.accountsView.ventures', icon: RocketIcon },
  vehicles: { labelKey: 'sidebar.accountsView.cars', icon: CarIcon },
  assets: { labelKey: 'sidebar.accountsView.assets', icon: HouseIcon },
  loans: { labelKey: 'sidebar.accountsView.loans', icon: HandCoinsIcon },
};

export const DEFAULT_SECTION_ORDER = Object.keys(SIDEBAR_SECTION_META) as SidebarSectionKey[];

export const TOGGLEABLE_SIDEBAR_SECTIONS = DEFAULT_SECTION_ORDER.map((key) => ({ key, ...SIDEBAR_SECTION_META[key] }));

const isSectionKey = (key: string): key is SidebarSectionKey => Object.hasOwn(SIDEBAR_SECTION_META, key);

/** Every section exactly once: unknown and repeated keys are dropped, absent ones go last. */
export const resolveSectionOrder = ({ stored = [] }: { stored?: string[] }): SidebarSectionKey[] =>
  uniq([...stored.filter(isSectionKey), ...DEFAULT_SECTION_ORDER]);

/** Sections are visible until the user hides them. */
export const resolveSidebarSections = ({ stored }: { stored?: SidebarSectionsConfig }): SidebarSectionsConfig => ({
  portfolios: stored?.portfolios ?? true,
  ventures: stored?.ventures ?? true,
  vehicles: stored?.vehicles ?? true,
  loans: stored?.loans ?? true,
  assets: stored?.assets ?? true,
});

export const useSidebarSections = () => {
  const shownSettings = useShownSidebarSettings();

  return {
    sidebarSections: computed(() => resolveSidebarSections({ stored: shownSettings.value?.sidebarSections })),
    sectionOrder: computed(() => resolveSectionOrder({ stored: shownSettings.value?.sidebarSectionsOrder })),
  };
};
