import type { SidebarNavLayoutItem, SidebarNavPageId } from '@bt/shared/types';
import { isEqual, pickBy } from 'lodash-es';

import { SIDEBAR_NAV_PAGES } from './nav-items';
import { DEFAULT_NAV_TREE, type NavNode, isPageShown, resolveNavTree } from './nav-tree';
import type { SidebarSettings } from './use-sidebar-editor';
import {
  DEFAULT_SECTION_ORDER,
  type SidebarSectionKey,
  resolveSectionOrder,
  resolveSidebarSections,
} from './use-sidebar-sections';

const PAGE_IDS = Object.keys(SIDEBAR_NAV_PAGES) as SidebarNavPageId[];

export const createSidebarDraft = ({ settings }: { settings: SidebarSettings }) => ({
  tree: resolveNavTree({ layout: settings.sidebarNavLayout }),
  pages: Object.fromEntries(PAGE_IDS.map((id) => [id, isPageShown({ id, visibility: settings.sidebarNav })])) as Record<
    SidebarNavPageId,
    boolean
  >,
  sections: resolveSidebarSections({ stored: settings.sidebarSections }),
  sectionOrder: resolveSectionOrder({ stored: settings.sidebarSectionsOrder }),
});

type SidebarDraft = ReturnType<typeof createSidebarDraft>;

/** The default arrangement is stored as an empty list, so it keeps following later changes to the default. */
const toNavLayout = ({ tree }: { tree: NavNode[] }): SidebarNavLayoutItem[] =>
  isEqual(tree, DEFAULT_NAV_TREE)
    ? []
    : tree.map(({ id, children }) => (children ? { id, children: children.map((page) => page.id) } : { id }));

const toSectionsOrder = ({ order }: { order: SidebarSectionKey[] }) =>
  isEqual(order, DEFAULT_SECTION_ORDER) ? [] : order;

export const draftToSettings = ({ draft }: { draft: SidebarDraft }): SidebarSettings => ({
  sidebarNavLayout: toNavLayout({ tree: draft.tree }),
  sidebarNav: { ...draft.pages },
  sidebarSections: { ...draft.sections },
  sidebarSectionsOrder: [...draft.sectionOrder],
});

const changedFlags = <T extends object>({ current, saved }: { current: T; saved: T }): Partial<T> =>
  pickBy(current, (value, key) => value !== saved[key as keyof T]);

/**
 * Holds only what the user changed since `settings` was read: sending the whole draft would undo
 * switches flipped meanwhile in another tab or on another device.
 */
export const buildSidebarPatch = ({ draft, settings }: { draft: SidebarDraft; settings: SidebarSettings }) => {
  const saved = createSidebarDraft({ settings });
  return {
    ...(!isEqual(draft.tree, saved.tree) && { sidebarNavLayout: toNavLayout({ tree: draft.tree }) }),
    ...(!isEqual(draft.sectionOrder, saved.sectionOrder) && {
      sidebarSectionsOrder: toSectionsOrder({ order: draft.sectionOrder }),
    }),
    sidebarNav: changedFlags({ current: draft.pages, saved: saved.pages }),
    sidebarSections: changedFlags({ current: draft.sections, saved: saved.sections }),
  };
};
