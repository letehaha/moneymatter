import { ROUTES_NAMES } from '@/routes/constants';
import type { SidebarNavPageId } from '@bt/shared/types';
import {
  CalculatorIcon,
  CalendarClockIcon,
  CalendarDaysIcon,
  ChartColumnIcon,
  CreditCardIcon,
  FlagIcon,
  GroupIcon,
  HandCoinsIcon,
  LayersIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  RepeatIcon,
  RocketIcon,
  TargetIcon,
  TrendingUpIcon,
  WalletIcon,
  WrenchIcon,
  ZapIcon,
} from '@lucide/vue';
import type { Component } from 'vue';

export type SidebarNavGroupId = 'accounts' | 'transactions' | 'planned';

interface SidebarNavPage {
  routeName: string;
  labelKey: string;
  icon: Component;
}

interface SidebarNavGroup {
  labelKey: string;
  icon: Component;
  /** When this is the group's only visible page, the group turns into a plain link to it. */
  mainPage?: SidebarNavPageId;
}

export const SIDEBAR_NAV_PAGES: Record<SidebarNavPageId, SidebarNavPage> = {
  dashboard: { routeName: ROUTES_NAMES.home, labelKey: 'navigation.dashboard', icon: LayoutDashboardIcon },
  accountsList: { routeName: ROUTES_NAMES.accounts, labelKey: 'navigation.accountsList', icon: WalletIcon },
  loans: { routeName: ROUTES_NAMES.loans, labelKey: 'navigation.loans', icon: HandCoinsIcon },
  investments: { routeName: ROUTES_NAMES.investments, labelKey: 'navigation.investments', icon: TrendingUpIcon },
  venture: { routeName: ROUTES_NAMES.venture, labelKey: 'navigation.venture', icon: RocketIcon },
  transactionsList: {
    routeName: ROUTES_NAMES.transactions,
    labelKey: 'navigation.allTransactions',
    icon: CreditCardIcon,
  },
  review: { routeName: ROUTES_NAMES.review, labelKey: 'navigation.review', icon: ListChecksIcon },
  transactionGroups: {
    routeName: ROUTES_NAMES.transactionGroups,
    labelKey: 'navigation.transactionGroups',
    icon: GroupIcon,
  },
  optimizations: { routeName: ROUTES_NAMES.optimizations, labelKey: 'navigation.optimizations', icon: WrenchIcon },
  automations: { routeName: ROUTES_NAMES.automations, labelKey: 'navigation.automations', icon: ZapIcon },
  calendar: { routeName: ROUTES_NAMES.calendar, labelKey: 'navigation.calendar', icon: CalendarDaysIcon },
  budget: { routeName: ROUTES_NAMES.budget, labelKey: 'navigation.budget', icon: CalculatorIcon },
  goals: { routeName: ROUTES_NAMES.goals, labelKey: 'navigation.planned.goals', icon: FlagIcon },
  trackers: { routeName: ROUTES_NAMES.plannedTrackers, labelKey: 'navigation.planned.budgets', icon: TargetIcon },
  recurringPayments: {
    routeName: ROUTES_NAMES.plannedSubscriptions,
    labelKey: 'navigation.planned.subscriptions',
    icon: RepeatIcon,
  },
  analytics: { routeName: ROUTES_NAMES.analytics, labelKey: 'navigation.analytics', icon: ChartColumnIcon },
};

export const SIDEBAR_NAV_GROUPS: Record<SidebarNavGroupId, SidebarNavGroup> = {
  accounts: { labelKey: 'navigation.accounts', icon: LayersIcon, mainPage: 'accountsList' },
  transactions: { labelKey: 'navigation.transactions', icon: CreditCardIcon, mainPage: 'transactionsList' },
  planned: { labelKey: 'navigation.planned.planned', icon: CalendarClockIcon },
};
