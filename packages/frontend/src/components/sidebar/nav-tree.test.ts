import { router } from '@/routes';
import type { SidebarNavPageId } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { SIDEBAR_NAV_PAGES } from './nav-items';
import { BOTTOM_NAV_TREE, DEFAULT_NAV_TREE, buildNavItems, resolveNavTree } from './nav-tree';

const itemsFor = ({
  layout,
  visibility,
  activePage,
}: {
  layout?: Parameters<typeof resolveNavTree>[0]['layout'];
  visibility?: Parameters<typeof buildNavItems>[0]['visibility'];
  activePage?: SidebarNavPageId;
}) => buildNavItems({ tree: resolveNavTree({ layout }), visibility, activePage });

const outline = ({ layout }: { layout: Parameters<typeof resolveNavTree>[0]['layout'] }) =>
  resolveNavTree({ layout }).map(({ id, children }) =>
    children ? { id, children: children.map((page) => page.id) } : { id },
  );

const activeIds = ({ items }: { items: ReturnType<typeof buildNavItems> }) =>
  items.flatMap((item) => [item, ...(item.children ?? [])]).flatMap((item) => (item.isActive ? [item.id] : []));

describe('resolveNavTree', () => {
  it('returns the default menu, holding every page once, without a stored layout', () => {
    const tree = resolveNavTree({});
    expect(tree).toEqual(DEFAULT_NAV_TREE);
    const pageIds = tree.flatMap((node) => node.children?.map(({ id }) => id) ?? [node.id]);
    expect([...pageIds].sort()).toEqual(Object.keys(SIDEBAR_NAV_PAGES).sort());
  });

  it('keeps a saved order and pages moved in and out of groups', () => {
    const layout = [
      { id: 'investments' },
      { id: 'planned', children: ['goals', 'dashboard'] },
      { id: 'budget' },
      {
        id: 'transactions',
        children: ['automations', 'transactionsList', 'transactionGroups', 'review', 'optimizations'],
      },
      { id: 'accounts', children: ['venture', 'accountsList', 'loans', 'trackers', 'recurringPayments'] },
      { id: 'analytics' },
      { id: 'calendar' },
    ];
    expect(outline({ layout })).toEqual(layout);
  });

  it('keeps a group empty after its pages were moved out, and leaves it out of the menu', () => {
    const moved = ['budget', 'goals', 'trackers', 'recurringPayments'];
    const layout = [...moved.map((id) => ({ id })), { id: 'planned', children: [] }, { id: 'analytics' }];
    expect(outline({ layout }).slice(-6)).toEqual(layout);
    expect(itemsFor({ layout }).some(({ id }) => id === 'planned')).toBe(false);
  });

  it('gives pages and groups missing from the layout their default place', () => {
    const layout = [{ id: 'analytics' }, { id: 'accounts', children: ['venture', 'accountsList'] }, { id: 'goals' }];
    expect(outline({ layout })).toEqual([
      { id: 'dashboard' },
      { id: 'analytics' },
      { id: 'accounts', children: ['venture', 'accountsList', 'loans', 'investments'] },
      {
        id: 'transactions',
        children: ['transactionsList', 'review', 'transactionGroups', 'optimizations', 'automations'],
      },
      { id: 'calendar' },
      { id: 'planned', children: ['budget', 'trackers', 'recurringPayments'] },
      { id: 'goals' },
    ]);
  });

  it('drops unknown and repeated ids, and a group nested in a group', () => {
    const tree = resolveNavTree({
      layout: [
        { id: 'removed-page' },
        { id: 'toString' },
        { id: 'accounts', children: ['loans', 'loans', 'planned', 'removed-page'] },
        { id: 'loans' },
        { id: 'accounts', children: ['goals'] },
      ],
    });
    const ids = tree.flatMap((node) => [node.id, ...(node.children ?? []).map(({ id }) => id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(tree.find(({ id }) => id === 'accounts')!.children!.map(({ id }) => id)).toEqual([
      'accountsList',
      'loans',
      'investments',
      'venture',
    ]);
    expect(tree).toHaveLength(DEFAULT_NAV_TREE.length);
  });
});

describe('buildNavItems', () => {
  it('highlights a page and the group it is in, wherever it was moved', () => {
    expect(activeIds({ items: itemsFor({ activePage: 'investments' }) })).toEqual(['accounts', 'investments']);
    expect(activeIds({ items: itemsFor({ layout: [{ id: 'investments' }], activePage: 'investments' }) })).toEqual([
      'investments',
    ]);
    expect(
      activeIds({
        items: itemsFor({ layout: [{ id: 'planned', children: ['investments'] }], activePage: 'investments' }),
      }),
    ).toEqual(['planned', 'investments']);
    expect(activeIds({ items: itemsFor({}) })).toEqual([]);
  });

  it('leaves out hidden pages, still highlighting the group of a hidden one', () => {
    const items = itemsFor({ visibility: { calendar: false, loans: false }, activePage: 'loans' });
    expect(items.map(({ id }) => id)).toEqual(['dashboard', 'accounts', 'transactions', 'planned', 'analytics']);
    expect(items[1]!.children!.map(({ id }) => id)).toEqual(['accountsList', 'investments', 'venture']);
    expect(activeIds({ items })).toEqual(['accounts']);
  });

  it('links a group to its first visible page, and drops a group with none', () => {
    const items = itemsFor({
      visibility: { budget: false, accountsList: false, loans: false, investments: false, venture: false },
    });
    expect(items.map(({ id }) => id)).toEqual(['dashboard', 'transactions', 'calendar', 'planned', 'analytics']);
    expect(items.find(({ id }) => id === 'planned')!.routeName).toBe(SIDEBAR_NAV_PAGES.goals.routeName);
  });

  it('turns a group into a link only when its main page is the last one left', () => {
    const [, onlyMain] = itemsFor({ visibility: { loans: false, investments: false, venture: false } });
    expect(onlyMain).toMatchObject({ id: 'accounts', routeName: SIDEBAR_NAV_PAGES.accountsList.routeName });
    expect(onlyMain!.children).toBeUndefined();

    const [, onlyLoans] = itemsFor({ visibility: { accountsList: false, investments: false, venture: false } });
    expect(onlyLoans!.children!.map(({ id }) => id)).toEqual(['loans']);
  });

  it('keeps the four links of the mobile bottom bar', () => {
    const items = buildNavItems({ tree: BOTTOM_NAV_TREE, activePage: 'transactionsList' });
    expect(items.map(({ id }) => id)).toEqual(['dashboard', 'accounts', 'transactions', 'analytics']);
    expect(items.every(({ children }) => !children)).toBe(true);
    expect(activeIds({ items })).toEqual(['transactions']);
  });
});

describe('route highlighting', () => {
  it('marks the route of every sidebar page with that page', () => {
    const marked = Object.entries(SIDEBAR_NAV_PAGES).map(([id, { routeName }]) => [
      id,
      router.resolve({ name: routeName }).meta.navItem,
    ]);
    expect(marked).toEqual(Object.keys(SIDEBAR_NAV_PAGES).map((id) => [id, id]));
  });

  it.each([
    ['/portfolios/1', 'investments'],
    ['/portfolios/1/holdings/2', 'investments'],
    ['/portfolios/1/import-transactions', 'investments'],
    ['/venture/platforms', 'venture'],
    ['/venture/deals/1', 'venture'],
    ['/accounts/vehicles/1', 'accountsList'],
    ['/accounts/integrations/1', 'accountsList'],
    ['/transactions/trash', 'transactionsList'],
    ['/transactions/optimizations/transfers', 'optimizations'],
    ['/transactions/optimizations/ai-categorization', 'optimizations'],
    ['/transactions/optimizations/reconciliation', 'optimizations'],
    ['/transactions/automations/1', 'automations'],
    ['/loans/1', 'loans'],
    ['/account/1', 'accountsList'],
    ['/budget/1', 'budget'],
    ['/goals/1', 'goals'],
    ['/planned/trackers/1', 'trackers'],
    ['/planned/recurring-payments/1', 'recurringPayments'],
    ['/transactions/automations/new', 'automations'],
    ['/analytics/cash-flow', 'analytics'],
    ['/settings/appearance', undefined],
  ])('maps %s to %s', (path, page) => {
    expect(router.resolve(path).meta.navItem).toBe(page);
  });
});
