import { useLocalStorage } from '@vueuse/core';

// Key order is the default panel order and the anchor for inserting new sections into saved layouts.
export const PANEL_SECTION_TITLES = {
  breakdown: 'budgetPlans.panel.breakdown',
  note: 'budgetPlans.panel.note.label',
  transactions: 'budgetPlans.panel.lineTransactions.title',
  coverage: 'budgetPlans.panel.nextPeriodCoverage',
  cashForecast: 'budgetPlans.panel.cashForecast',
  scheduled: 'budgetPlans.panel.scheduled',
  trend: 'budgetPlans.panel.trend.title',
  averages: 'budgetPlans.panel.averages.title',
  pace: 'budgetPlans.panel.pace',
  goals: 'budgetPlans.panel.goals',
  goal: 'budgetPlans.panel.goal',
} as const;

export type PanelSection = keyof typeof PANEL_SECTION_TITLES;

const PANEL_SECTIONS = Object.keys(PANEL_SECTION_TITLES) as PanelSection[];

// The mobile drawer keeps its own state, so sections collapsed on desktop still start open there.
export const usePanelSections = ({ drawer }: { drawer?: boolean } = {}) =>
  useLocalStorage<Record<PanelSection, boolean>>(
    drawer ? 'budget-plan:drawer-open-sections' : 'budget-plan:panel-open-sections',
    Object.fromEntries(PANEL_SECTIONS.map((section) => [section, true])) as Record<PanelSection, boolean>,
    { mergeDefaults: true },
  );

type PanelSectionLayout = { order: PanelSection[]; hidden: PanelSection[] };

export const defaultPanelSectionLayout = (): PanelSectionLayout => ({ order: [...PANEL_SECTIONS], hidden: [] });

const knownSections = (value: unknown): PanelSection[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (key): key is PanelSection => typeof key === 'string' && Object.hasOwn(PANEL_SECTION_TITLES, key),
          ),
        ),
      ]
    : [];

/**
 * Stored layout with unknown or repeated keys dropped. A section added since it was saved goes right
 * before its default successor when the layout has it, otherwise last.
 */
export const sanitizePanelSectionLayout = (stored: unknown): PanelSectionLayout => {
  const { order: storedOrder, hidden } = (stored ?? {}) as Partial<Record<keyof PanelSectionLayout, unknown>>;
  const order = knownSections(storedOrder);
  for (let index = PANEL_SECTIONS.length - 1; index >= 0; index--) {
    const key = PANEL_SECTIONS[index]!;
    if (order.includes(key)) continue;
    const successor = PANEL_SECTIONS[index + 1];
    const at = successor ? order.indexOf(successor) : -1;
    order.splice(at === -1 ? order.length : at, 0, key);
  }
  return { order, hidden: knownSections(hidden) };
};

export const usePanelSectionLayout = () =>
  useLocalStorage<PanelSectionLayout>('budget-plan:panel-layout', defaultPanelSectionLayout(), {
    mergeDefaults: sanitizePanelSectionLayout,
  });
