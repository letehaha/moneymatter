import { describe, expect, it } from 'vitest';

import { buildSidebarPatch, createSidebarDraft } from './sidebar-draft';

describe('buildSidebarPatch', () => {
  it('sends only what changed, so switches flipped elsewhere survive', () => {
    const settings = {
      sidebarNav: { investments: false },
      sidebarSections: { portfolios: false, ventures: true, vehicles: true, loans: true, assets: true },
    };
    const draft = createSidebarDraft({ settings });
    expect(draft.pages).toMatchObject({ investments: false, loans: true, calendar: true });
    expect(buildSidebarPatch({ draft, settings })).toEqual({ sidebarNav: {}, sidebarSections: {} });

    draft.pages.calendar = false;
    draft.sections.loans = false;
    draft.tree.reverse();
    draft.sectionOrder.reverse();
    expect(buildSidebarPatch({ draft, settings })).toEqual({
      sidebarNavLayout: [
        { id: 'analytics' },
        { id: 'planned', children: ['budget', 'goals', 'trackers', 'recurringPayments'] },
        { id: 'calendar' },
        {
          id: 'transactions',
          children: ['transactionsList', 'review', 'transactionGroups', 'optimizations', 'automations'],
        },
        { id: 'accounts', children: ['accountsList', 'loans', 'investments', 'venture'] },
        { id: 'dashboard' },
      ],
      sidebarSectionsOrder: ['loans', 'assets', 'vehicles', 'ventures', 'portfolios'],
      sidebarNav: { calendar: false },
      sidebarSections: { loans: false },
    });
  });

  it('stores the default arrangement as an empty layout', () => {
    const settings = {
      sidebarNavLayout: [{ id: 'investments' }],
      sidebarNav: { goals: false },
      sidebarSectionsOrder: ['loans'],
    };
    const patch = buildSidebarPatch({ draft: createSidebarDraft({ settings: {} }), settings });
    expect(patch).toEqual({
      sidebarNavLayout: [],
      sidebarSectionsOrder: [],
      sidebarNav: { goals: true },
      sidebarSections: {},
    });
  });
});
