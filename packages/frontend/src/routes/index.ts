import { config } from '@/common/config';
import { i18nChunkGuard } from '@/i18n/route-guard';
import { RESET_PASSWORD_PATH } from '@/lib/reset-password-token';
import type { RouteRecordRaw } from 'vue-router';
import { createRouter, createWebHistory } from 'vue-router';

import { ROUTES_NAMES } from './constants';
import { authPageGuard, baseCurrencyExists, billingPageGuard, redirectRouteGuard } from './guards';

export { ROUTES_NAMES } from './constants';

// A new first path segment must also go into nginx.conf, or the page answers 404 in production.
const routes: RouteRecordRaw[] = [
  {
    path: '/app',
    name: ROUTES_NAMES.dashboard,
    component: () => import('@/layouts/dashboard.vue'),
    beforeEnter: [redirectRouteGuard, baseCurrencyExists],
    redirect: () => ({ name: ROUTES_NAMES.home }),
    meta: {
      // Layout chunks loaded for all dashboard pages. `pages/payees` is in here
      // because PayeeSelectField / the New Payee dialog can be reached from any
      // route via the transaction-create dialog; loading it lazily races the
      // first render and leaves option labels stuck on raw keys. `pages/review`
      // is here for the review icons in that dialog and on the payee pages.
      i18nChunks: ['layout', 'dialogs', 'forms', 'errors', 'pages/payees', 'pages/review'],
    },
    children: [
      {
        path: '/dashboard',
        name: ROUTES_NAMES.home,
        component: () => import('@/pages/dashboard/dashboard.vue'),
        meta: { navItem: 'dashboard', i18nChunks: ['pages/dashboard', 'pages/transactions'] },
      },
      {
        // Target of every push notification: resolves the notification by id, marks it read and
        // replaces itself with the type's real route.
        path: '/notifications/:id',
        name: ROUTES_NAMES.notificationOpen,
        component: () => import('@/pages/notification-open/index.vue'),
      },
      {
        path: '/accounts',
        name: ROUTES_NAMES.accounts,
        component: () => import('@/pages/accounts/accounts.vue'),
        meta: { navItem: 'accountsList', i18nChunks: ['pages/accounts', 'pages/account-integrations'] },
      },
      {
        path: '/account/:id',
        name: ROUTES_NAMES.account,
        component: () => import('@/pages/account/account.vue'),
        meta: { navItem: 'accountsList', i18nChunks: ['pages/account', 'pages/transactions'] },
      },
      {
        path: '/accounts/vehicles/:id',
        name: ROUTES_NAMES.accountsVehicleDetails,
        component: () => import('@/pages/accounts/vehicle-details.vue'),
        meta: {
          navItem: 'accountsList',
          i18nChunks: ['pages/accounts', 'pages/account', 'pages/transactions'],
        },
      },
      {
        path: '/accounts/integrations',
        redirect: { name: ROUTES_NAMES.accounts },
      },
      {
        path: '/accounts/integrations/:connectionId',
        name: ROUTES_NAMES.accountIntegrationDetails,
        component: () => import('@/pages/accounts/integrations/details.vue'),
        meta: { navItem: 'accountsList', i18nChunks: ['pages/account-integrations'] },
      },
      {
        path: '/bank-callback',
        name: ROUTES_NAMES.bankCallback,
        component: () => import('@/pages/bank-callback.vue'),
        meta: { i18nChunks: ['pages/account-integrations'] },
      },
      {
        path: '/plaid-callback',
        name: ROUTES_NAMES.plaidCallback,
        component: () => import('@/pages/accounts/integrations/plaid-callback.vue'),
        meta: { i18nChunks: ['pages/account-integrations'] },
      },
      {
        path: '/loans',
        name: ROUTES_NAMES.loans,
        component: () => import('@/pages/loans/index.vue'),
        meta: { navItem: 'loans', i18nChunks: ['pages/loans'] },
      },
      {
        path: '/loans/:id',
        name: ROUTES_NAMES.loanDetail,
        component: () => import('@/pages/loans/detail.vue'),
        meta: { navItem: 'loans', i18nChunks: ['pages/loans', 'pages/transactions', 'pages/account'] },
      },
      {
        path: '/investments',
        name: ROUTES_NAMES.investments,
        component: () => import('@/pages/investments/investments.vue'),
        meta: { navItem: 'investments', i18nChunks: ['pages/investments'] },
      },
      {
        path: '/portfolios/:portfolioId',
        name: ROUTES_NAMES.portfolioDetail,
        component: () => import('@/pages/portfolios/portfolio-detail.vue'),
        meta: {
          navItem: 'investments',
          i18nChunks: ['pages/portfolio-detail', 'pages/investments', 'pages/transactions'],
        },
      },
      {
        path: '/portfolios/:portfolioId/holdings/:securityId',
        name: ROUTES_NAMES.portfolioHolding,
        component: () => import('@/pages/portfolios/holding-detail.vue'),
        meta: {
          navItem: 'investments',
          i18nChunks: ['pages/portfolio-detail', 'pages/investments', 'pages/transactions'],
        },
      },
      {
        path: '/portfolios/:portfolioId/import-transactions',
        name: ROUTES_NAMES.portfolioTransactionsImport,
        component: () => import('@/pages/portfolios/transactions-import/page.vue'),
        meta: {
          navItem: 'investments',
          i18nChunks: ['pages/investments-import', 'pages/portfolio-detail'],
        },
      },
      {
        path: '/venture',
        name: ROUTES_NAMES.venture,
        component: () => import('@/pages/venture/venture.vue'),
        meta: { navItem: 'venture', i18nChunks: ['pages/venture'] },
      },
      {
        path: '/venture/platforms',
        name: ROUTES_NAMES.venturePlatformsList,
        component: () => import('@/pages/venture/platforms.vue'),
        meta: { navItem: 'venture', i18nChunks: ['pages/venture'] },
      },
      {
        path: '/venture/deals/:dealId',
        name: ROUTES_NAMES.ventureDealDetail,
        component: () => import('@/pages/venture/deal-detail.vue'),
        meta: { navItem: 'venture', i18nChunks: ['pages/venture', 'pages/transactions'] },
      },
      {
        path: '/analytics',
        name: ROUTES_NAMES.analytics,
        component: () => import('@/pages/analytics/index.vue'),
        meta: { navItem: 'analytics', i18nChunks: ['pages/analytics', 'pages/transactions'] },
        children: [
          {
            path: 'trends-comparison',
            name: ROUTES_NAMES.analyticsTrendsComparison,
            component: () => import('@/pages/analytics/subpages/annual-overview/index.vue'),
          },
          {
            path: 'cash-flow',
            name: ROUTES_NAMES.analyticsCashFlow,
            component: () => import('@/pages/analytics/subpages/cash-flow/index.vue'),
          },
          {
            path: 'net-worth-history',
            name: ROUTES_NAMES.analyticsNetWorthHistory,
            component: () => import('@/pages/analytics/subpages/net-worth-history/index.vue'),
          },
          {
            path: 'fire',
            name: ROUTES_NAMES.analyticsFire,
            component: () => import('@/pages/analytics/subpages/fire/index.vue'),
          },
          {
            path: 'net-worth-drivers',
            name: ROUTES_NAMES.analyticsNetWorthDrivers,
            component: () => import('@/pages/analytics/subpages/net-worth-drivers/index.vue'),
          },
          {
            path: 'investment-contributions',
            name: ROUTES_NAMES.analyticsInvestmentContributions,
            component: () => import('@/pages/analytics/subpages/investment-contributions/index.vue'),
          },
          {
            path: 'pivot-report',
            name: ROUTES_NAMES.analyticsPivotReport,
            component: () => import('@/pages/analytics/subpages/pivot-report/index.vue'),
          },
          {
            path: 'investment-calculator',
            name: ROUTES_NAMES.analyticsInvestmentCalculator,
            component: () => import('@/pages/analytics/subpages/investment-calculator/index.vue'),
          },
        ],
      },
      // The "Budget" (budget plans). Trackers live under /planned.
      {
        path: '/budget',
        name: ROUTES_NAMES.budget,
        component: () => import('@/pages/budget/budget.vue'),
        meta: { navItem: 'budget', i18nChunks: ['pages/budget-plans'] },
      },
      {
        path: '/budget/:planId',
        name: ROUTES_NAMES.budgetPlan,
        component: () => import('@/pages/budget/budget-plan.vue'),
        meta: { navItem: 'budget', i18nChunks: ['pages/budget-plans', 'pages/transactions'] },
      },
      {
        path: '/planned',
        name: ROUTES_NAMES.planned,
        component: () => import('@/pages/planned/index.vue'),
        redirect: { name: ROUTES_NAMES.plannedSubscriptions },
        meta: { i18nChunks: ['pages/planned'] },
        children: [
          {
            path: 'recurring-payments',
            name: ROUTES_NAMES.plannedSubscriptions,
            component: () => import('@/pages/planned/subscriptions/index.vue'),
            // The Loans tab opens the loan form.
            meta: { navItem: 'recurringPayments', i18nChunks: ['pages/loans'] },
          },
          {
            path: 'recurring-payments/:id',
            name: ROUTES_NAMES.plannedSubscriptionDetails,
            component: () => import('@/pages/planned/subscriptions/subscription-details.vue'),
            meta: { navItem: 'recurringPayments' },
          },
          {
            path: 'trackers',
            name: ROUTES_NAMES.plannedTrackers,
            component: () => import('@/pages/trackers/trackers.vue'),
            meta: { navItem: 'trackers', i18nChunks: ['pages/budgets'] },
          },
          {
            path: 'trackers/:id',
            name: ROUTES_NAMES.plannedTrackerDetails,
            component: () => import('@/pages/trackers/trackers-info/index.vue'),
            meta: {
              navItem: 'trackers',
              i18nChunks: ['pages/budgets', 'pages/budget-details', 'pages/transactions'],
            },
          },
        ],
      },
      {
        path: '/goals',
        name: ROUTES_NAMES.goals,
        component: () => import('@/pages/goals/goals.vue'),
        meta: { navItem: 'goals', i18nChunks: ['pages/goals'] },
      },
      {
        path: '/goals/:goalId',
        name: ROUTES_NAMES.goalDetails,
        component: () => import('@/pages/goals/goal-details.vue'),
        meta: { navItem: 'goals', i18nChunks: ['pages/goals'] },
      },
      // Backward-compat redirects for the old /planned/subscriptions URLs, so links
      // already sent (e.g. payment reminder emails) still resolve after the rename
      // to /planned/recurring-payments.
      {
        path: '/planned/subscriptions',
        name: ROUTES_NAMES.subscriptions,
        redirect: { name: ROUTES_NAMES.plannedSubscriptions },
      },
      {
        path: '/planned/subscriptions/:id',
        name: ROUTES_NAMES.subscriptionDetails,
        redirect: (to) => ({
          name: ROUTES_NAMES.plannedSubscriptionDetails,
          params: { id: to.params.id },
        }),
      },
      {
        path: '/transactions',
        name: ROUTES_NAMES.transactions,
        component: () => import('@/pages/records/root.vue'),
        meta: { navItem: 'transactionsList', i18nChunks: ['pages/transactions'] },
      },
      {
        path: '/transactions/trash',
        name: ROUTES_NAMES.transactionsTrash,
        component: () => import('@/pages/transactions-trash/index.vue'),
        meta: { navItem: 'transactionsList', i18nChunks: ['pages/transactions'] },
      },
      {
        path: '/transactions/review',
        name: ROUTES_NAMES.review,
        component: () => import('@/pages/review/index.vue'),
        meta: {
          navItem: 'review',
          i18nChunks: ['pages/review', 'pages/transactions', 'pages/loans'],
        },
      },
      {
        path: '/calendar',
        name: ROUTES_NAMES.calendar,
        component: () => import('@/pages/calendar/index.vue'),
        meta: { navItem: 'calendar', i18nChunks: ['pages/calendar', 'pages/transactions'] },
      },
      {
        path: '/transaction-groups',
        name: ROUTES_NAMES.transactionGroups,
        component: () => import('@/pages/transaction-groups/index.vue'),
        meta: { navItem: 'transactionGroups', i18nChunks: ['pages/transactions'] },
      },
      {
        path: '/transactions/optimizations',
        name: ROUTES_NAMES.optimizations,
        component: () => import('@/pages/optimizations/index.vue'),
        meta: {
          navItem: 'optimizations',
          i18nChunks: ['pages/optimizations', 'pages/automations', 'pages/transactions'],
        },
      },
      {
        path: '/transactions/optimizations/transfers',
        name: ROUTES_NAMES.optimizationsTransfers,
        component: () => import('@/pages/optimizations/transfers/index.vue'),
        meta: {
          navItem: 'optimizations',
          i18nChunks: ['pages/optimizations', 'pages/transactions'],
        },
      },
      {
        path: '/transactions/optimizations/ai-categorization',
        name: ROUTES_NAMES.optimizationsAiCategorization,
        component: () => import('@/pages/optimizations/ai-categorization/index.vue'),
        meta: {
          navItem: 'optimizations',
          i18nChunks: ['pages/optimizations', 'pages/transactions'],
        },
      },
      {
        path: '/transactions/optimizations/reconciliation',
        name: ROUTES_NAMES.optimizationsReconciliation,
        component: () => import('@/pages/optimizations/reconciliation/index.vue'),
        meta: {
          navItem: 'optimizations',
          i18nChunks: ['pages/optimizations', 'pages/transactions'],
        },
      },
      {
        path: '/transactions/automations',
        name: ROUTES_NAMES.automations,
        component: () => import('@/pages/automations/index.vue'),
        meta: { navItem: 'automations', i18nChunks: ['pages/automations'] },
      },
      {
        path: '/transactions/automations/new',
        name: ROUTES_NAMES.automationCreate,
        component: () => import('@/pages/automations/editor.vue'),
        meta: { navItem: 'automations', i18nChunks: ['pages/automations'] },
      },
      {
        path: '/transactions/automations/:id',
        name: ROUTES_NAMES.automationDetails,
        component: () => import('@/pages/automations/editor.vue'),
        meta: { navItem: 'automations', i18nChunks: ['pages/automations'] },
      },
      {
        path: '/settings',
        name: ROUTES_NAMES.settings,
        component: () => import('@/pages/settings/settings.vue'),
        meta: {
          i18nChunks: [
            'settings/index',
            'settings/categories',
            'settings/tags',
            'settings/currencies',
            'settings/custom-investments',
            'settings/accounts-groups',
            'settings/data-management',
            'settings/appearance',
            'settings/language',
            'settings/general',
            'settings/ai',
            'settings/security',
            'settings/notifications',
            'settings/admin',
            'settings/ai-integrations',
            'settings/plan-billing',
            'pages/shared-with-me',
            'pages/household',
          ],
        },
        children: [
          {
            path: 'categories',
            name: ROUTES_NAMES.settingsCategories,
            component: () => import('@/pages/settings/subpages/categories/index.vue'),
            meta: { i18nChunks: ['settings/categories'] },
          },
          {
            path: 'plan-billing',
            name: ROUTES_NAMES.settingsPlanBilling,
            beforeEnter: billingPageGuard,
            component: () => import('@/pages/settings/subpages/plan-billing/index.vue'),
            meta: { i18nChunks: ['settings/plan-billing'] },
          },
          {
            path: 'tags',
            name: ROUTES_NAMES.settingsTags,
            component: () => import('@/pages/settings/subpages/tags/index.vue'),
            meta: { i18nChunks: ['settings/tags'] },
          },
          {
            path: 'payees',
            name: ROUTES_NAMES.settingsPayees,
            component: () => import('@/pages/settings/subpages/payees/index.vue'),
            redirect: { name: ROUTES_NAMES.settingsPayeesManage },
            meta: { i18nChunks: ['pages/payees'] },
            children: [
              {
                path: 'manage',
                name: ROUTES_NAMES.settingsPayeesManage,
                component: () => import('@/pages/settings/subpages/payees/pages/manage.vue'),
              },
              {
                path: 'settings',
                name: ROUTES_NAMES.settingsPayeesSettings,
                component: () => import('@/pages/settings/subpages/payees/pages/settings.vue'),
              },
            ],
          },
          {
            path: 'payees/:id',
            name: ROUTES_NAMES.settingsPayeeDetail,
            component: () => import('@/pages/settings/subpages/payees/detail.vue'),
            meta: { i18nChunks: ['pages/payees'] },
          },
          {
            path: 'currencies',
            name: ROUTES_NAMES.settingsCurrencies,
            component: () => import('@/pages/settings/subpages/currencies/index.vue'),
            meta: { i18nChunks: ['settings/currencies'] },
          },
          {
            path: 'custom-investments',
            name: ROUTES_NAMES.settingsCustomInvestments,
            component: () => import('@/pages/settings/subpages/custom-investments/index.vue'),
            meta: { i18nChunks: ['settings/custom-investments', 'pages/portfolio-detail'] },
          },
          {
            path: 'custom-investments/:id',
            name: ROUTES_NAMES.settingsCustomInvestmentDetail,
            component: () => import('@/pages/settings/subpages/custom-investments/detail.vue'),
            meta: { i18nChunks: ['settings/custom-investments', 'pages/portfolio-detail'] },
          },
          {
            path: 'accounts',
            name: ROUTES_NAMES.settingsAccounts,
            component: () => import('@/pages/settings/subpages/accounts-groups/index.vue'),
            meta: { i18nChunks: ['settings/accounts-groups'] },
          },
          {
            path: 'data-management',
            name: ROUTES_NAMES.settingsDataManagement,
            component: () => import('@/pages/settings/subpages/data-management/index.vue'),
            redirect: { name: ROUTES_NAMES.settingsDataManagementImport },
            meta: { i18nChunks: ['settings/data-management'] },
            children: [
              {
                path: 'import',
                name: ROUTES_NAMES.settingsDataManagementImport,
                component: () => import('@/pages/settings/subpages/data-management/pages/import.vue'),
              },
              {
                path: 'export',
                name: ROUTES_NAMES.settingsDataManagementExport,
                component: () => import('@/pages/settings/subpages/data-management/pages/export.vue'),
              },
            ],
          },
          {
            path: 'data-management/export/configure',
            name: ROUTES_NAMES.settingsDataManagementExportConfigure,
            component: () => import('@/pages/settings/subpages/data-management/pages/export-configure.vue'),
            meta: { i18nChunks: ['settings/data-management'] },
          },
          {
            path: 'data-management/import/csv',
            name: ROUTES_NAMES.importCsv,
            component: () => import('@/pages/import-export/csv-import.vue'),
            meta: {
              i18nChunks: ['pages/import-csv', 'pages/import-shared', 'settings/data-management'],
            },
          },
          {
            path: 'data-management/import/text-source',
            name: ROUTES_NAMES.importStatement,
            component: () => import('@/pages/import-export/statement-parser/index.vue'),
            meta: { i18nChunks: ['pages/import-statement', 'pages/import-shared', 'settings/data-management'] },
          },
          {
            path: 'data-management/import/ynab',
            name: ROUTES_NAMES.importYnab,
            component: () => import('@/pages/import-export/ynab-import/index.vue'),
            meta: {
              i18nChunks: ['pages/import-ynab', 'pages/import-shared', 'settings/data-management'],
            },
          },
          {
            path: 'data-management/import/budget-bakers-wallet',
            name: ROUTES_NAMES.importBudgetBakersWallet,
            component: () => import('@/pages/import-export/budget-bakers-wallet-import/index.vue'),
            meta: {
              i18nChunks: ['pages/import-budget-bakers-wallet', 'pages/import-shared', 'settings/data-management'],
            },
          },
          {
            path: 'data-management/import/ms-money',
            name: ROUTES_NAMES.importMsMoney,
            component: () => import('@/pages/import-export/ms-money-import/index.vue'),
            meta: {
              i18nChunks: ['pages/import-ms-money', 'pages/import-shared', 'settings/data-management'],
            },
          },
          {
            path: 'data-management/import/ofx',
            name: ROUTES_NAMES.importOfx,
            component: () => import('@/pages/import-export/ofx-import/index.vue'),
            meta: {
              i18nChunks: ['pages/import-ofx', 'pages/import-shared', 'settings/data-management'],
            },
          },
          {
            path: 'data-management/import/history',
            name: ROUTES_NAMES.importHistory,
            component: () => import('@/pages/import-export/import-history/index.vue'),
            meta: { i18nChunks: ['pages/import-history', 'settings/data-management'] },
          },
          {
            path: 'appearance',
            name: ROUTES_NAMES.settingsAppearance,
            component: () => import('@/pages/settings/subpages/appearance/index.vue'),
            meta: { i18nChunks: ['settings/appearance'] },
          },
          {
            path: 'language',
            name: ROUTES_NAMES.settingsLanguage,
            component: () => import('@/pages/settings/subpages/language/index.vue'),
            meta: { i18nChunks: ['settings/language'] },
          },
          {
            path: 'transactions',
            name: ROUTES_NAMES.settingsTransactions,
            component: () => import('@/pages/settings/subpages/transactions/index.vue'),
            meta: { i18nChunks: ['settings/general'] },
          },
          { path: 'general', redirect: { name: ROUTES_NAMES.settingsTransactions } },
          {
            path: 'notifications',
            name: ROUTES_NAMES.settingsNotifications,
            component: () => import('@/pages/settings/subpages/notifications/index.vue'),
            meta: { i18nChunks: ['settings/general', 'settings/notifications'] },
          },
          {
            path: 'bank-sync',
            name: ROUTES_NAMES.settingsBankSync,
            beforeEnter: () => (config.isBankLinkingDisabled ? { name: ROUTES_NAMES.settings } : true),
            component: () => import('@/pages/settings/subpages/bank-sync/index.vue'),
            meta: { i18nChunks: ['settings/general'] },
          },
          {
            path: 'backup',
            name: ROUTES_NAMES.settingsBackup,
            component: () => import('@/pages/settings/subpages/backup/index.vue'),
            meta: { i18nChunks: ['settings/security'] },
          },
          {
            path: 'admin',
            name: ROUTES_NAMES.settingsAdmin,
            component: () => import('@/pages/settings/subpages/admin/index.vue'),
            meta: { i18nChunks: ['settings/admin'] },
          },
          {
            path: 'ai',
            name: ROUTES_NAMES.settingsAi,
            component: () => import('@/pages/settings/subpages/ai/index.vue'),
            redirect: { name: ROUTES_NAMES.settingsAiFeatures },
            // Chunk names match the Crowdin files, so the merged page keeps both.
            meta: { i18nChunks: ['settings/ai', 'settings/ai-integrations'] },
            children: [
              {
                path: 'features',
                name: ROUTES_NAMES.settingsAiFeatures,
                component: () => import('@/pages/settings/subpages/ai/pages/features.vue'),
              },
              {
                path: 'models',
                name: ROUTES_NAMES.settingsAiModels,
                component: () => import('@/pages/settings/subpages/ai/pages/models.vue'),
              },
              {
                path: 'connected-apps',
                name: ROUTES_NAMES.settingsAiConnectedApps,
                component: () => import('@/pages/settings/subpages/ai/pages/connected-apps.vue'),
              },
              { path: 'keys', redirect: { name: ROUTES_NAMES.settingsAiModels } },
              { path: 'endpoints', redirect: { name: ROUTES_NAMES.settingsAiModels } },
            ],
          },
          {
            path: 'security',
            name: ROUTES_NAMES.settingsSecurity,
            component: () => import('@/pages/settings/subpages/security/index.vue'),
            redirect: { name: ROUTES_NAMES.settingsSecurityLoginMethods },
            meta: { i18nChunks: ['settings/security'] },
            children: [
              {
                path: 'login-methods',
                name: ROUTES_NAMES.settingsSecurityLoginMethods,
                component: () => import('@/pages/settings/subpages/security/pages/login-methods.vue'),
              },
              {
                path: 'sessions',
                name: ROUTES_NAMES.settingsSecuritySessions,
                component: () => import('@/pages/settings/subpages/security/pages/sessions.vue'),
              },
              {
                path: 'password',
                name: ROUTES_NAMES.settingsSecurityPassword,
                component: () => import('@/pages/settings/subpages/security/pages/password.vue'),
              },
              {
                path: 'two-factor',
                name: ROUTES_NAMES.settingsSecurityTwoFactor,
                component: () => import('@/pages/settings/subpages/security/pages/two-factor.vue'),
              },
              { path: 'backup', redirect: { name: ROUTES_NAMES.settingsBackup } },
              {
                path: 'danger',
                name: ROUTES_NAMES.settingsSecurityDanger,
                component: () => import('@/pages/settings/subpages/security/pages/danger-zone.vue'),
              },
            ],
          },
          {
            path: 'ai-integrations',
            redirect: { name: ROUTES_NAMES.settingsAiConnectedApps },
          },
          {
            path: 'sharing',
            name: ROUTES_NAMES.settingsSharing,
            component: () => import('@/pages/settings/subpages/sharing/index.vue'),
            meta: { i18nChunks: ['pages/shared-with-me', 'pages/household'] },
          },
          { path: 'shared-with-me', redirect: { name: ROUTES_NAMES.settingsSharing } },
          { path: 'household', redirect: { name: ROUTES_NAMES.settingsSharing } },
        ],
      },
    ],
  },
  {
    path: '/auth',
    name: ROUTES_NAMES.auth,
    component: () => import('@/layouts/auth.vue'),
    redirect: () => ({ name: ROUTES_NAMES.signIn }),
    children: [
      {
        path: '/sign-in',
        name: ROUTES_NAMES.signIn,
        beforeEnter: authPageGuard,
        component: () => import('@/pages/auth/login.vue'),
        meta: { i18nChunks: ['auth/sign-in'] },
      },
      {
        path: '/sign-up',
        name: ROUTES_NAMES.signUp,
        beforeEnter: authPageGuard,
        component: () => import('@/pages/auth/register.vue'),
        meta: { i18nChunks: ['auth/sign-up'] },
      },
      {
        path: '/verify-email',
        name: ROUTES_NAMES.verifyEmail,
        component: () => import('@/pages/auth/verify-email.vue'),
        meta: { i18nChunks: ['auth/verify-email'] },
      },
      {
        path: '/forgot-password',
        name: ROUTES_NAMES.forgotPassword,
        component: () => import('@/pages/auth/forgot-password.vue'),
        meta: { i18nChunks: ['auth/password-reset'] },
      },
      {
        // No authPageGuard: a signed-in user who forgot their password still needs to finish the reset.
        path: RESET_PASSWORD_PATH,
        name: ROUTES_NAMES.resetPassword,
        component: () => import('@/pages/auth/reset-password.vue'),
        meta: { i18nChunks: ['auth/password-reset'] },
      },
      {
        path: '/welcome',
        name: ROUTES_NAMES.welcome,
        beforeEnter: redirectRouteGuard,
        component: () => import('@/pages/auth/welcome.vue'),
        meta: {
          i18nChunks: ['auth/welcome', 'forms', 'layout', 'pages/dashboard', 'settings/appearance'],
          ownsLanguageSelector: true,
        },
      },
      {
        path: '/auth/callback',
        name: ROUTES_NAMES.authCallback,
        component: () => import('@/pages/auth/oauth-callback.vue'),
        meta: { i18nChunks: ['auth/welcome'] },
      },
      {
        path: '/oauth/authorize',
        name: ROUTES_NAMES.oauthAuthorize,
        component: () => import('@/pages/auth/oauth-authorize.vue'),
        meta: { i18nChunks: ['auth/oauth-authorize'] },
      },
    ],
  },
  // In production, "/" is served by Astro (via nginx). In dev, redirect to the app.
  {
    path: '/',
    redirect: { name: ROUTES_NAMES.dashboard },
  },
  {
    path: '/:pathMatch(.*)*',
    name: ROUTES_NAMES.notFound,
    component: () => import('@/pages/not-found/not-found.vue'),
    meta: { i18nChunks: ['errors'] },
  },
];

export const router = createRouter({
  history: createWebHistory(),
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore dunno why but TS is stupidly angry here for now reason, after
  // adding nested routes for settings
  routes,
});

// Register global i18n chunk loading guard
router.beforeResolve(i18nChunkGuard);
