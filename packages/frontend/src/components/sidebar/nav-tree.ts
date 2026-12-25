import type { SidebarNavConfig, SidebarNavLayoutItem, SidebarNavPageId } from '@bt/shared/types';
import type { Component } from 'vue';

import { SIDEBAR_NAV_GROUPS, SIDEBAR_NAV_PAGES, type SidebarNavGroupId } from './nav-items';

export interface NavPageNode {
  id: SidebarNavPageId;
  children?: undefined;
}

interface NavGroupNode {
  id: SidebarNavGroupId;
  children: NavPageNode[];
}

export type NavNode = NavPageNode | NavGroupNode;

export interface SidebarNavItem {
  id: SidebarNavPageId | SidebarNavGroupId;
  labelKey: string;
  icon: Component;
  /** For a group, its first visible page. */
  routeName: string;
  isActive: boolean;
  children?: SidebarNavItem[];
}

const pageNodes = ({ ids }: { ids: SidebarNavPageId[] }): NavPageNode[] => ids.map((id) => ({ id }));

export const DEFAULT_NAV_TREE: readonly NavNode[] = [
  { id: 'dashboard' },
  { id: 'accounts', children: pageNodes({ ids: ['accountsList', 'loans', 'investments', 'venture'] }) },
  {
    id: 'transactions',
    children: pageNodes({ ids: ['transactionsList', 'review', 'transactionGroups', 'optimizations', 'automations'] }),
  },
  { id: 'calendar' },
  { id: 'planned', children: pageNodes({ ids: ['budget', 'goals', 'trackers', 'recurringPayments'] }) },
  { id: 'analytics' },
];

export const BOTTOM_NAV_TREE: readonly NavNode[] = [
  { id: 'dashboard' },
  { id: 'accounts', children: pageNodes({ ids: ['accountsList'] }) },
  { id: 'transactions', children: pageNodes({ ids: ['transactionsList'] }) },
  { id: 'analytics' },
];

export const isPageShown = ({ id, visibility }: { id: SidebarNavPageId; visibility?: SidebarNavConfig }) =>
  visibility?.[id] !== false;

const isPageId = (id: string): id is SidebarNavPageId => Object.hasOwn(SIDEBAR_NAV_PAGES, id);
const isGroupId = (id: string): id is SidebarNavGroupId => Object.hasOwn(SIDEBAR_NAV_GROUPS, id);

/** Puts `node` after the siblings that precede it by default. */
const insertAtDefaultPlace = <T extends NavNode>({
  list,
  node,
  defaults,
}: {
  list: T[];
  node: T;
  defaults: readonly NavNode[];
}) => {
  const preceding = defaults.slice(
    0,
    defaults.findIndex(({ id }) => id === node.id),
  );
  const lastPreceding = list.findLastIndex(({ id }) => preceding.some((sibling) => sibling.id === id));
  list.splice(lastPreceding + 1, 0, node);
};

/** Every page and group exactly once: unknown and repeated ids are dropped, absent ones get their default place. */
export const resolveNavTree = ({ layout = [] }: { layout?: SidebarNavLayoutItem[] }): NavNode[] => {
  const placed = new Set<string>();
  const place = ({ id }: { id: string }) => !placed.has(id) && !!placed.add(id);

  const tree: NavNode[] = [];
  for (const { id, children = [] } of layout) {
    if (isGroupId(id) && place({ id }))
      tree.push({ id, children: pageNodes({ ids: children.filter(isPageId).filter((page) => place({ id: page })) }) });
    else if (isPageId(id) && place({ id })) tree.push({ id });
  }

  for (const node of DEFAULT_NAV_TREE) {
    if (place({ id: node.id })) {
      insertAtDefaultPlace({
        list: tree,
        node: node.children ? { id: node.id, children: [] } : { id: node.id },
        defaults: DEFAULT_NAV_TREE,
      });
    }
    if (!node.children) continue;

    const group = tree.find((item): item is NavGroupNode => item.id === node.id)!;
    for (const { id } of node.children) {
      if (place({ id })) insertAtDefaultPlace({ list: group.children, node: { id }, defaults: node.children });
    }
  }

  return tree;
};

export const buildNavItems = ({
  tree,
  visibility,
  activePage,
}: {
  tree: readonly NavNode[];
  visibility?: SidebarNavConfig;
  activePage: SidebarNavPageId | undefined;
}): SidebarNavItem[] => {
  const toItems = ({ nodes }: { nodes: readonly NavPageNode[] }): SidebarNavItem[] =>
    nodes
      .filter(({ id }) => isPageShown({ id, visibility }))
      .map(({ id }) => ({ id, ...SIDEBAR_NAV_PAGES[id], isActive: id === activePage }));

  return tree.flatMap((node) => {
    if (!node.children) return toItems({ nodes: [node] });

    const children = toItems({ nodes: node.children });
    const [first] = children;
    if (!first) return [];

    const { mainPage, labelKey, icon } = SIDEBAR_NAV_GROUPS[node.id];
    const group = {
      id: node.id,
      labelKey,
      icon,
      routeName: first.routeName,
      // A hidden page still highlights the group it belongs to.
      isActive: node.children.some(({ id }) => id === activePage),
    };
    return children.length === 1 && first.id === mainPage ? [group] : [{ ...group, children }];
  });
};
