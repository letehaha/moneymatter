import type { RecordId } from '@bt/shared/types';
import Accounts from '@models/accounts.model';
import BudgetLines from '@models/budget-lines.model';
import BudgetPlans from '@models/budget-plans.model';
import Categories from '@models/categories.model';
import Goals from '@models/goals.model';
import ImportBatches from '@models/import-batches.model';
import Portfolios from '@models/investments/portfolios.model';
import Securities from '@models/investments/securities.model';
import WatchlistItems from '@models/investments/watchlist-items.model';
import LoanDetails from '@models/loan-details.model';
import Payees from '@models/payees.model';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import TrackerLines from '@models/tracker-lines.model';
import Trackers from '@models/trackers.model';
import TransactionGroups from '@models/transaction-groups.model';
import TransactionSplits from '@models/transaction-splits.model';
import TransactionTemplates from '@models/transaction-templates.model';
import Transactions from '@models/transactions.model';
import VentureEvents from '@models/venture/venture-events.model';
import { Model, Op, type ModelStatic } from 'sequelize';

import type { BackupParentScope } from './registry';

async function idsWhere({
  model,
  where,
}: {
  model: ModelStatic<Model>;
  where: Record<string, unknown>;
}): Promise<RecordId[]> {
  const rows = (await model.findAll({ where, attributes: ['id'], raw: true, paranoid: false })) as unknown as {
    id: RecordId;
  }[];
  return rows.map((r) => r.id);
}

/**
 * Resolves and memoizes the set of parent-record ids a user owns, so an export
 * dumps each parent only once even when several child tables scope off it
 * (e.g. Holdings, InvestmentTransactions, and PortfolioBalances all filter on
 * the user's portfolio ids). `paranoid: false` everywhere: soft-deleted
 * parents' children must travel with the backup too.
 */
export function createScopeResolver({ userId }: { userId: number }) {
  const cache = new Map<BackupParentScope, Promise<RecordId[]>>();

  const loaders: Record<BackupParentScope, () => Promise<RecordId[]>> = {
    accounts: () => idsWhere({ model: Accounts, where: { userId } }),
    categories: () => idsWhere({ model: Categories, where: { userId } }),
    payees: () => idsWhere({ model: Payees, where: { userId } }),
    loanDetails: () => idsWhere({ model: LoanDetails, where: { userId } }),
    portfolios: () => idsWhere({ model: Portfolios, where: { userId } }),
    transactions: () => idsWhere({ model: Transactions, where: { userId } }),
    transactionSplits: () => idsWhere({ model: TransactionSplits, where: { userId } }),
    transactionGroups: () => idsWhere({ model: TransactionGroups, where: { userId } }),
    transactionTemplates: () => idsWhere({ model: TransactionTemplates, where: { userId } }),
    trackers: () => idsWhere({ model: Trackers, where: { userId } }),
    subscriptions: () => idsWhere({ model: Subscriptions, where: { userId } }),
    ventureEvents: () => idsWhere({ model: VentureEvents, where: { userId } }),
    subscriptionPeriods: async () => {
      const subscriptionIds = await getScope({ scope: 'subscriptions' });
      if (subscriptionIds.length === 0) return [];
      return idsWhere({ model: SubscriptionPeriods, where: { subscriptionId: { [Op.in]: subscriptionIds } } });
    },
    importBatches: () => idsWhere({ model: ImportBatches, where: { userId } }),
    budgetPlans: () => idsWhere({ model: BudgetPlans, where: { userId } }),
    budgetLines: async () => {
      const planIds = await getScope({ scope: 'budgetPlans' });
      if (planIds.length === 0) return [];
      return idsWhere({ model: BudgetLines, where: { planId: { [Op.in]: planIds } } });
    },
    trackerLines: async () => {
      const trackerIds = await getScope({ scope: 'trackers' });
      if (trackerIds.length === 0) return [];
      return idsWhere({ model: TrackerLines, where: { trackerId: { [Op.in]: trackerIds } } });
    },
    goals: () => idsWhere({ model: Goals, where: { userId } }),
    customSecurities: () => idsWhere({ model: Securities, where: { ownerUserId: userId } }),
    watchlistItems: async () => {
      const portfolioIds = await getScope({ scope: 'portfolios' });
      if (portfolioIds.length === 0) return [];
      return idsWhere({ model: WatchlistItems, where: { portfolioId: { [Op.in]: portfolioIds } } });
    },
  };

  function getScope({ scope }: { scope: BackupParentScope }): Promise<RecordId[]> {
    let cached = cache.get(scope);
    if (!cached) {
      cached = loaders[scope]();
      cache.set(scope, cached);
    }
    return cached;
  }

  return { getScope };
}

export type ScopeResolver = ReturnType<typeof createScopeResolver>;
