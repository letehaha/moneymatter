import type { PlacedDashboardWidget } from '@/api/user-settings';
import { ensureChunkLoaded } from '@/i18n';
import type { Component } from 'vue';

import AssetsLiabilitiesSkeleton from './skeletons/assets-liabilities-skeleton.vue';
import BalanceTrendSkeleton from './skeletons/balance-trend-skeleton.vue';
import BudgetSkeleton from './skeletons/budget-skeleton.vue';
import CashAccountsSkeleton from './skeletons/cash-accounts-skeleton.vue';
import CashFlowSkeleton from './skeletons/cash-flow-skeleton.vue';
import CategorySpendingTrackerSkeleton from './skeletons/category-spending-tracker-skeleton.vue';
import CreditUtilizationSkeleton from './skeletons/credit-utilization-skeleton.vue';
import FireProgressSkeleton from './skeletons/fire-progress-skeleton.vue';
import GoalsSkeleton from './skeletons/goals-skeleton.vue';
import LatestRecordsSkeleton from './skeletons/latest-records-skeleton.vue';
import NetWorthSkeleton from './skeletons/net-worth-skeleton.vue';
import PlannedOverviewSkeleton from './skeletons/planned-overview-skeleton.vue';
import SpendingCategoriesSkeleton from './skeletons/spending-categories-skeleton.vue';
import SpendingPaceSkeleton from './skeletons/spending-pace-skeleton.vue';
import SubscriptionsOverviewSkeleton from './skeletons/subscriptions-overview-skeleton.vue';
import TagAnalysisSkeleton from './skeletons/tag-analysis-skeleton.vue';
import TaxesSkeleton from './skeletons/taxes-skeleton.vue';
import TrackedSecuritiesSkeleton from './skeletons/tracked-securities-skeleton.vue';
import TrackersSkeleton from './skeletons/trackers-skeleton.vue';

interface WidgetConfigOption {
  key: string;
  label: string;
  defaultValue?: string;
  choices: { value: string; label: string }[];
}

interface WidgetDefinition {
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
  /** Shown while the widget chunk loads; the widget renders the same one while its data loads. */
  skeleton: Component;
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
    skeleton: BalanceTrendSkeleton,
    name: 'dashboard.widgets.registry.balanceTrend.name',
    description: 'dashboard.widgets.registry.balanceTrend.description',
    defaultW: 8,
    defaultH: 6,
    component: () => import('@/components/widgets/balance-trend.vue'),
    needsPeriod: true,
  },
  'spending-pace': {
    id: 'spending-pace',
    skeleton: SpendingPaceSkeleton,
    name: 'dashboard.widgets.registry.spendingPace.name',
    description: 'dashboard.widgets.registry.spendingPace.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/spending-pace-widget/index.vue'),
    needsPeriod: false,
  },
  'spending-categories': {
    id: 'spending-categories',
    skeleton: SpendingCategoriesSkeleton,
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
    skeleton: TagAnalysisSkeleton,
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
    skeleton: LatestRecordsSkeleton,
    name: 'dashboard.widgets.registry.latestRecords.name',
    description: 'dashboard.widgets.registry.latestRecords.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/latest-records.vue'),
    needsPeriod: false,
  },
  'category-spending-tracker': {
    id: 'category-spending-tracker',
    skeleton: CategorySpendingTrackerSkeleton,
    name: 'dashboard.widgets.registry.categoryTracker.name',
    description: 'dashboard.widgets.registry.categoryTracker.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/category-spending-tracker/index.vue'),
    needsPeriod: true,
  },
  'cash-flow': {
    id: 'cash-flow',
    skeleton: CashFlowSkeleton,
    name: 'dashboard.widgets.registry.cashFlow.name',
    description: 'dashboard.widgets.registry.cashFlow.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/cash-flow-widget/index.vue'),
    needsPeriod: true,
  },
  taxes: {
    id: 'taxes',
    skeleton: TaxesSkeleton,
    name: 'dashboard.widgets.registry.taxes.name',
    description: 'dashboard.widgets.registry.taxes.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/taxes-widget/index.vue'),
    needsPeriod: false,
  },
  'net-worth': {
    id: 'net-worth',
    skeleton: NetWorthSkeleton,
    name: 'dashboard.widgets.registry.netWorth.name',
    description: 'dashboard.widgets.registry.netWorth.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/net-worth-widget/index.vue'),
    needsPeriod: true,
  },
  'cash-accounts': {
    id: 'cash-accounts',
    skeleton: CashAccountsSkeleton,
    name: 'dashboard.widgets.registry.cashAccounts.name',
    description: 'dashboard.widgets.registry.cashAccounts.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/cash-accounts-widget/index.vue'),
    needsPeriod: false,
  },
  'assets-liabilities': {
    id: 'assets-liabilities',
    skeleton: AssetsLiabilitiesSkeleton,
    name: 'dashboard.widgets.registry.assetsLiabilities.name',
    description: 'dashboard.widgets.registry.assetsLiabilities.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/assets-liabilities-widget/index.vue'),
    needsPeriod: false,
  },
  'credit-utilization': {
    id: 'credit-utilization',
    skeleton: CreditUtilizationSkeleton,
    name: 'dashboard.widgets.registry.creditUtilization.name',
    description: 'dashboard.widgets.registry.creditUtilization.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/credit-utilization-widget.vue'),
    needsPeriod: false,
  },
  'planned-overview': {
    id: 'planned-overview',
    skeleton: PlannedOverviewSkeleton,
    name: 'dashboard.widgets.registry.plannedOverview.name',
    description: 'dashboard.widgets.registry.plannedOverview.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/planned-overview.vue'),
    needsPeriod: false,
  },
  'subscriptions-overview': {
    id: 'subscriptions-overview',
    skeleton: SubscriptionsOverviewSkeleton,
    name: 'dashboard.widgets.registry.subscriptions.name',
    description: 'dashboard.widgets.registry.subscriptions.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/subscriptions-overview.vue'),
    needsPeriod: false,
  },
  budget: {
    id: 'budget',
    skeleton: BudgetSkeleton,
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
    skeleton: TrackersSkeleton,
    name: 'dashboard.widgets.registry.trackers.name',
    description: 'dashboard.widgets.registry.trackers.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/trackers-widget/index.vue'),
    needsPeriod: false,
  },
  goals: {
    id: 'goals',
    skeleton: GoalsSkeleton,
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
  'tracked-securities': {
    id: 'tracked-securities',
    skeleton: TrackedSecuritiesSkeleton,
    name: 'dashboard.widgets.registry.trackedSecurities.name',
    description: 'dashboard.widgets.registry.trackedSecurities.description',
    defaultW: 4,
    defaultH: 6,
    component: () => import('@/components/widgets/tracked-securities-widget/index.vue'),
    needsPeriod: false,
  },
  [FIRE_WIDGET_ID]: {
    id: FIRE_WIDGET_ID,
    skeleton: FireProgressSkeleton,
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
