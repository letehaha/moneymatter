import { LINKED_TRANSFER_NATURES } from '@bt/shared/types';
import { findTransactions } from '@models/transactions-query';
import Transactions, { fullTransactionIncludes } from '@models/transactions.model';
import TransferSuggestionDismissals from '@models/transfer-suggestion-dismissals.model';
import { getAccessibleAccountIdsForUser } from '@services/sharing/auth/get-accessible-account-ids.service';
import { Op } from 'sequelize';

import { calculateConfidence } from './transfer-confidence';

interface DismissalItem {
  expense: Transactions;
  income: Transactions;
  confidence: number;
  dismissedAt: Date;
}

const notLinkedLeg = ({
  as,
  accessibleIds,
}: {
  as: 'expenseTransaction' | 'incomeTransaction';
  accessibleIds: string[];
}) => ({
  association: as,
  attributes: [],
  required: true,
  where: { transferNature: { [Op.notIn]: LINKED_TRANSFER_NATURES }, accountId: { [Op.in]: accessibleIds } },
});

/**
 * The pairs the user rejected, newest rejection first. A pair whose leg has since been linked
 * as a transfer is left out: it can no longer be linked or offered again.
 */
export async function listTransferSuggestionDismissals({
  userId,
  limit,
  offset,
}: {
  userId: number;
  limit: number;
  offset: number;
}): Promise<{ total: number; items: DismissalItem[] }> {
  const accessibleIds = await getAccessibleAccountIdsForUser({ userId });
  if (accessibleIds.length === 0) return { total: 0, items: [] };

  const { count, rows } = await TransferSuggestionDismissals.findAndCountAll({
    where: { userId },
    include: [
      notLinkedLeg({ as: 'expenseTransaction', accessibleIds }),
      notLinkedLeg({ as: 'incomeTransaction', accessibleIds }),
    ],
    order: [
      ['createdAt', 'DESC'],
      ['expenseTransactionId', 'ASC'],
      ['incomeTransactionId', 'ASC'],
    ],
    limit,
    offset,
  });

  if (rows.length === 0) return { total: count, items: [] };

  const transactions = await findTransactions({
    planned: { visibleTo: userId },
    access: { accessibleTo: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
    where: { id: { [Op.in]: rows.flatMap((row) => [row.expenseTransactionId, row.incomeTransactionId]) } },
    include: fullTransactionIncludes(),
  });
  const byId = new Map(transactions.map((tx) => [tx.id, tx]));

  const items = rows.flatMap((row) => {
    const expense = byId.get(row.expenseTransactionId);
    const income = byId.get(row.incomeTransactionId);
    if (!expense || !income) return [];
    const confidence = calculateConfidence({
      expenseRefAmount: expense.refAmount,
      matchRefAmount: income.refAmount,
      expenseTime: new Date(expense.time),
      matchTime: new Date(income.time),
      expenseCurrency: expense.currencyCode,
      matchCurrency: income.currencyCode,
    });
    return [{ expense, income, confidence, dismissedAt: row.createdAt }];
  });

  return { total: count, items };
}
