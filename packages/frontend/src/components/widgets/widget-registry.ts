import type { PlacedDashboardWidget } from '@/api/user-settings';
import { ensureChunkLoaded } from '@/i18n';
import type { Component } from 'vue';

export interface WidgetConfigOption {
  key: string;
  label: string;
  defaultValue?: string;
  choices: { value: string; label: string }[];
}

export interface WidgetDefinition {
  id: string;
  name: string;
  description: string;
  /** Grid cells, not pixels. */
  defaultW: number;
  defaultH: number;
  /** Lower below `DEFAULT_WIDGET_MIN_SIZE` only once the widget has a layout for that size. */
  minW?: number;
  minH?: number;
  component: () => Promise<{ default: Component }>;
  needsPeriod: boolean;
  configOptions?: WidgetConfigOption[];
  /** Can be added more than once, each copy with its own config. */
  multiInstance?: boolean;
}

export const FIRE_WIDGET_ID = 'fire-progress';

export const DEFAULT_WIDGET_MIN_SIZE = { w: 3, h: 4 };

export const WIDGET_REGISTRY: Record<string, WidgetDefinition> = {
  'balance-trend': {
    id: 'balance-trend',
    name: 'dashboard.widgets.registry.balanceTrend.name',
    description: 'dashboard.widgets.registry.balanceTrend.description',
    defaultW: 8,
    defaultH: 6,
    component: () => import('@/components/widgets/balance-trend.vue'),
    needsPeriod: true,
  },
  'spending-pace': {
    id: 'spending-pace',
    name: 'dashboard.widgets.registry.spendingPace.name',
    description: 'dashboard.widgets.registry.spendingPace.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/spending-pace-widget/index.vue'),
    needsPeriod: false,
  },
  'spending-categories': {
    id: 'spending-categories',
    name: 'dashboard.widgets.registry.spendingCategories.name',
    description: 'dashboard.widgets.registry.spendingCategories.description',
    defaultW: 4,
    defaultH: 6,
    minW: 2,
    component: () => import('@/components/widgets/expenses-structure/index.vue'),
    needsPeriod: true,
  },
  'tag-analysis': {
    id: 'tag-analysis',
    name: 'dashboard.widgets.registry.tagAnalysis.name',
    description: 'dashboard.widgets.registry.tagAnalysis.description',
    defaultW: 4,
    defaultH: 6,
    minW: 2,
    component: () => import('@/components/widgets/tag-analysis/index.vue'),
    needsPeriod: true,
    multiInstance: true,
  },
  'latest-records': {
    id: 'latest-records',
    name: 'dashboard.widgets.registry.latestRecords.name',
    description: 'dashboard.widgets.registry.latestRecords.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/latest-records.vue'),
    needsPeriod: false,
  },
  'category-spending-tracker': {
    id: 'category-spending-tracker',
    name: 'dashboard.widgets.registry.categoryTracker.name',
    description: 'dashboard.widgets.registry.categoryTracker.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/category-spending-tracker/index.vue'),
    needsPeriod: true,
  },
  'cash-flow': {
    id: 'cash-flow',
    name: 'dashboard.widgets.registry.cashFlow.name',
    description: 'dashboard.widgets.registry.cashFlow.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/cash-flow-widget/index.vue'),
    needsPeriod: true,
  },
  taxes: {
    id: 'taxes',
    name: 'dashboard.widgets.registry.taxes.name',
    description: 'dashboard.widgets.registry.taxes.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/taxes-widget/index.vue'),
    needsPeriod: false,
  },
  'net-worth': {
    id: 'net-worth',
    name: 'dashboard.widgets.registry.netWorth.name',
    description: 'dashboard.widgets.registry.netWorth.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/net-worth-widget/index.vue'),
    needsPeriod: true,
  },
  'cash-accounts': {
    id: 'cash-accounts',
    name: 'dashboard.widgets.registry.cashAccounts.name',
    description: 'dashboard.widgets.registry.cashAccounts.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/cash-accounts-widget/index.vue'),
    needsPeriod: false,
  },
  'assets-liabilities': {
    id: 'assets-liabilities',
    name: 'dashboard.widgets.registry.assetsLiabilities.name',
    description: 'dashboard.widgets.registry.assetsLiabilities.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/assets-liabilities-widget/index.vue'),
    needsPeriod: false,
  },
  'credit-utilization': {
    id: 'credit-utilization',
    name: 'dashboard.widgets.registry.creditUtilization.name',
    description: 'dashboard.widgets.registry.creditUtilization.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/credit-utilization-widget.vue'),
    needsPeriod: false,
  },
  'planned-overview': {
    id: 'planned-overview',
    name: 'dashboard.widgets.registry.plannedOverview.name',
    description: 'dashboard.widgets.registry.plannedOverview.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/planned-overview.vue'),
    needsPeriod: false,
  },
  'subscriptions-overview': {
    id: 'subscriptions-overview',
    name: 'dashboard.widgets.registry.subscriptions.name',
    description: 'dashboard.widgets.registry.subscriptions.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/subscriptions-overview.vue'),
    needsPeriod: false,
  },
  budget: {
    id: 'budget',
    name: 'dashboard.widgets.registry.budget.name',
    description: 'dashboard.widgets.registry.budget.description',
    defaultW: 4,
    defaultH: 6,
    // The line rows reuse budget page components, whose copy lives outside the dashboard chunk.
    component: () =>
      Promise.all([import('@/components/widgets/budget-widget.vue'), ensureChunkLoaded('pages/budget-plans')]).then(
        ([component]) => component,
      ),
    needsPeriod: false,
  },
  trackers: {
    id: 'trackers',
    name: 'dashboard.widgets.registry.trackers.name',
    description: 'dashboard.widgets.registry.trackers.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/trackers-widget/index.vue'),
    needsPeriod: false,
  },
  goals: {
    id: 'goals',
    name: 'dashboard.widgets.registry.goals.name',
    description: 'dashboard.widgets.registry.goals.description',
    defaultW: 4,
    defaultH: 6,
    // Status and timing copy comes from the goals page chunk.
    component: () =>
      Promise.all([import('@/components/widgets/goals-widget/index.vue'), ensureChunkLoaded('pages/goals')]).then(
        ([component]) => component,
      ),
    needsPeriod: false,
  },
  [FIRE_WIDGET_ID]: {
    id: FIRE_WIDGET_ID,
    name: 'dashboard.widgets.registry.fireProgress.name',
    description: 'dashboard.widgets.registry.fireProgress.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/fire-progress-widget/index.vue'),
    needsPeriod: false,
    configOptions: [
      {
        key: 'style',
        label: 'widgets.fireProgress.config.style.label',
        defaultValue: 'ring',
        choices: [
          { value: 'ring', label: 'widgets.fireProgress.config.style.ring' },
          { value: 'numbers', label: 'widgets.fireProgress.config.style.numbers' },
        ],
      },
    ],
  },
};

export const DEFAULT_DASHBOARD_LAYOUT: PlacedDashboardWidget[] = [
  { widgetId: 'balance-trend', id: 'balance-trend', x: 0, y: 0, w: 8, h: 6 },
  { widgetId: 'latest-records', id: 'latest-records', x: 8, y: 0, w: 4, h: 12 },
  { widgetId: 'subscriptions-overview', id: 'subscriptions-overview', x: 0, y: 6, w: 4, h: 6 },
  { widgetId: 'spending-categories', id: 'spending-categories', x: 4, y: 6, w: 4, h: 6 },
];
