import { isPerfDebugEnabled, registerPerfQueryHooks } from '@common/lib/perf/perf-debug';
import { types as pgTypes } from 'pg';
import { Sequelize } from 'sequelize-typescript';

import AccountGroupingModel from './accounts-groups/account-grouping.model';
import AccountGroupsModel from './accounts-groups/account-groups.model';
import AccountsModel from './accounts.model';
import BalancesModel from './balances.model';
import BankDataProviderConnectionsModel from './bank-data-provider-connections.model';
import BillingSubscriptionsModel from './billing-subscriptions.model';
import BillingWebhookEventsModel from './billing-webhook-events.model';
import BrandLogosModel from './brand-logos.model';
import BudgetAssignmentsModel from './budget-assignments.model';
import BudgetLineCategoriesModel from './budget-line-categories.model';
import BudgetLineGoalsModel from './budget-line-goals.model';
import BudgetLineGroupsModel from './budget-line-groups.model';
import BudgetLineNotesModel from './budget-line-notes.model';
import BudgetLinesModel from './budget-lines.model';
import BudgetPeriodsModel from './budget-periods.model';
import BudgetPlanAccountsModel from './budget-plan-accounts.model';
import BudgetPlansModel from './budget-plans.model';
import CategoriesModel from './categories.model';
import CategoryTagsModel from './category-tags.model';
import ChatAttachmentsModel from './chat-attachments.model';
import ChatMessagesModel from './chat-messages.model';
import ChatProposalsModel from './chat-proposals.model';
import ChatThreadsModel from './chat-threads.model';
import { connection } from './connection';
import CurrenciesModel from './currencies.model';
import DeviceTokensModel from './device-tokens.model';
import ExchangeRatesModel from './exchange-rates.model';
import FeatureUsagesModel from './feature-usages.model';
import GiftsModel from './gifts.model';
import GoalAccountsModel from './goal-accounts.model';
import GoalsModel from './goals.model';
import ImportBatchAccountEffectsModel from './import-batch-account-effects.model';
import ImportBatchesModel from './import-batches.model';
import HoldingsModel from './investments/holdings.model';
import InvestmentTransactionModel from './investments/investment-transaction.model';
import PortfolioBalancesModel from './investments/portfolio-balances.model';
import PortfolioTransfersModel from './investments/portfolio-transfers.model';
import PortfoliosModel from './investments/portfolios.model';
import SecuritiesModel from './investments/securities.model';
import SecurityCurrencyCacheModel from './investments/security-currency-cache.model';
import SecurityPricingModel from './investments/security-pricing.model';
import WatchlistAlertsModel from './investments/watchlist-alerts.model';
import WatchlistItemsModel from './investments/watchlist-items.model';
import WatchlistSectionsModel from './investments/watchlist-sections.model';
import LoanDetailsModel from './loan-details.model';
import LoanPaymentTagsModel from './loan-payment-tags.model';
import NotificationsModel from './notifications.model';
import PayeeAliasesModel from './payee-aliases.model';
import PayeeIgnoredNamesModel from './payee-ignored-names.model';
import PayeeTagsModel from './payee-tags.model';
import PayeesModel from './payees.model';
import PushSubscriptionsModel from './push-subscriptions.model';
import RefundTransactionsModel from './refund-transactions.model';
import ResourceSharesModel from './resource-shares.model';
import ShareInvitationsModel from './share-invitations.model';
import SignupLedgerModel from './signup-ledger.model';
import SubscriptionCandidatesModel from './subscription-candidates.model';
import SubscriptionPeriodNotificationsModel from './subscription-period-notifications.model';
import SubscriptionPeriodsModel from './subscription-periods.model';
import SubscriptionTagsModel from './subscription-tags.model';
import SubscriptionTransactionsModel from './subscription-transactions.model';
import SubscriptionsModel from './subscriptions.model';
import TagRemindersModel from './tag-reminders.model';
import TagsModel from './tags.model';
import TrackerCategoriesModel from './tracker-categories.model';
import TrackerLineCategoriesModel from './tracker-line-categories.model';
import TrackerLinesModel from './tracker-lines.model';
import TrackerSuggestionsModel from './tracker-suggestions.model';
import TrackerTagsModel from './tracker-tags.model';
import TrackerTransactionsModel from './tracker-transactions.model';
import TrackersModel from './trackers.model';
import TransactionAttachmentsModel from './transaction-attachments.model';
import TransactionAutomationsModel from './transaction-automations.model';
import TransactionGroupItemsModel from './transaction-group-items.model';
import TransactionGroupsModel from './transaction-groups.model';
import TransactionSplitTagsModel from './transaction-split-tags.model';
import TransactionSplitsModel from './transaction-splits.model';
import TransactionTagsModel from './transaction-tags.model';
import TransactionTemplateTagsModel from './transaction-template-tags.model';
import TransactionTemplatesModel from './transaction-templates.model';
import TransactionsModel from './transactions.model';
import TransferSuggestionDismissalsModel from './transfer-suggestion-dismissals.model';
import UserActiveDaysModel from './user-active-days.model';
import UserExchangeRatesModel from './user-exchange-rates.model';
import UserFeedbackEmailsModel from './user-feedback-emails.model';
import UserSettingsModel from './user-settings.model';
import UsersCurrenciesModel from './users-currencies.model';
import UsersModel from './users.model';
import VehiclesModel from './vehicles.model';
import VentureDealsModel from './venture/venture-deals.model';
import VentureEventLinksModel from './venture/venture-event-links.model';
import VentureEventsModel from './venture/venture-events.model';
import VenturePlatformsModel from './venture/venture-platforms.model';

// node-postgres returns BIGINT as string to preserve precision. The BIGINT values
// we read are counts (`COUNT(*)`), ids and sizes, which stay far below JS Number's
// safe 2^53 ceiling. Parse to Number so model getters, hooks, raw queries, and
// API serializers all see numbers uniformly. Money lives in DECIMAL columns, which
// pg keeps as exact strings. pg only invokes the parser for non-null values, so we
// don't need a null branch.
pgTypes.setTypeParser(pgTypes.builtins.INT8, (val) => Number(val));

const DBConfig: Record<string, unknown> = {
  host: process.env.APPLICATION_DB_HOST,
  username: process.env.APPLICATION_DB_USERNAME,
  password: process.env.APPLICATION_DB_PASSWORD,
  database: process.env.APPLICATION_DB_DATABASE,
  port: process.env.APPLICATION_DB_PORT,
  dialect: process.env.APPLICATION_DB_DIALECT,
};

const models = [
  UsersModel,
  AccountsModel,
  BalancesModel,
  BankDataProviderConnectionsModel,
  CategoriesModel,
  CurrenciesModel,
  ExchangeRatesModel,
  FeatureUsagesModel,
  NotificationsModel,
  RefundTransactionsModel,
  ResourceSharesModel,
  ShareInvitationsModel,
  TransactionsModel,
  UserExchangeRatesModel,
  UserSettingsModel,
  UsersCurrenciesModel,
  AccountGroupingModel,
  AccountGroupsModel,
  TrackersModel,
  TrackerCategoriesModel,
  TrackerTagsModel,
  TrackerTransactionsModel,
  TrackerLinesModel,
  TrackerSuggestionsModel,
  TrackerLineCategoriesModel,
  TagsModel,
  TagRemindersModel,
  TransactionTagsModel,
  TransactionSplitsModel,
  TransactionSplitTagsModel,
  TransactionGroupsModel,
  TransactionGroupItemsModel,
  TransactionTemplatesModel,
  BillingSubscriptionsModel,
  BillingWebhookEventsModel,
  SignupLedgerModel,
  TransactionTemplateTagsModel,
  HoldingsModel,
  InvestmentTransactionModel,
  SecuritiesModel,
  SecurityCurrencyCacheModel,
  SecurityPricingModel,
  PortfoliosModel,
  WatchlistSectionsModel,
  WatchlistItemsModel,
  WatchlistAlertsModel,
  PortfolioBalancesModel,
  PortfolioTransfersModel,
  SubscriptionsModel,
  SubscriptionPeriodsModel,
  SubscriptionPeriodNotificationsModel,
  SubscriptionTransactionsModel,
  SubscriptionTagsModel,
  SubscriptionCandidatesModel,
  PayeesModel,
  PayeeAliasesModel,
  BrandLogosModel,
  PayeeIgnoredNamesModel,
  PayeeTagsModel,
  CategoryTagsModel,
  TransferSuggestionDismissalsModel,
  VenturePlatformsModel,
  VentureDealsModel,
  VentureEventsModel,
  VentureEventLinksModel,
  VehiclesModel,
  LoanDetailsModel,
  LoanPaymentTagsModel,
  TransactionAutomationsModel,
  TransactionAttachmentsModel,
  ImportBatchesModel,
  ImportBatchAccountEffectsModel,
  BudgetPlansModel,
  BudgetLineGroupsModel,
  BudgetLinesModel,
  BudgetLineCategoriesModel,
  BudgetLineGoalsModel,
  BudgetPeriodsModel,
  BudgetAssignmentsModel,
  BudgetLineNotesModel,
  BudgetPlanAccountsModel,
  GoalsModel,
  GoalAccountsModel,
  DeviceTokensModel,
  GiftsModel,
  UserActiveDaysModel,
  UserFeedbackEmailsModel,
  PushSubscriptionsModel,
  ChatThreadsModel,
  ChatMessagesModel,
  ChatProposalsModel,
  ChatAttachmentsModel,
];

const sequelize = new Sequelize({
  ...DBConfig,
  database:
    process.env.NODE_ENV === 'test'
      ? `${DBConfig.database}-${process.env.JEST_WORKER_ID}`
      : (DBConfig.database as string),
  models,
  // Prod: a single dashboard load fans out several stats requests at once, so
  // keep enough warm connections (`min`) and let burst connections linger
  // (`idle`) — establishing a physical Postgres connection is slow and
  // otherwise happens in the middle of user requests.
  pool:
    process.env.NODE_ENV === 'test'
      ? { max: 50, min: 0, evict: 10_000 }
      : { max: 50, min: 10, idle: 30_000, evict: 60_000 },
  // TCP keepalive stops idle pooled connections from being silently dropped by
  // intermediate networking (Docker NAT/proxy) — a dead connection is only
  // discovered at checkout, forcing a slow reconnect inside a request.
  dialectOptions: { keepAlive: true },
  logging: process.env.DB_QUERY_LOGGING === 'true',
});

// Opt-in (PERF_DEBUG=true): count + time each query against the in-flight request.
if (isPerfDebugEnabled) {
  registerPerfQueryHooks(sequelize);
}

if (process.env.NODE_ENV === 'development') {
  console.log('DBConfig', DBConfig);
}

connection.sequelize = sequelize;
connection.Sequelize = Sequelize;

export { connection };
