import { type CurrencyMeta, RecordId, TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import type { Money } from '@common/types/money';
import { logger } from '@js/utils';
import Accounts from '@models/accounts.model';
import Categories from '@models/categories.model';
import Payees from '@models/payees.model';
import RefundTransactions from '@models/refund-transactions.model';
import SubscriptionTransactions from '@models/subscription-transactions.model';
import Subscriptions from '@models/subscriptions.model';
import Tags from '@models/tags.model';
import TransactionSplitTags from '@models/transaction-split-tags.model';
import TransactionSplits from '@models/transaction-splits.model';
import TransactionTags from '@models/transaction-tags.model';
import { findTransactions } from '@models/transactions-query';
import Transactions from '@models/transactions.model';
import { getCategoryPathNames } from '@services/categories/category-hierarchy';
import { attachTransactionCurrencyMeta } from '@services/currencies/effective-currency';
import { getAccessibleAccountIdsForUser } from '@services/sharing/auth/get-accessible-account-ids.service';
import { Op } from 'sequelize';

import type { ExportDateRange, TransactionRow } from '../types';
import { buildAccountIdsClause, buildDateRangeClause, resolveRelationName } from './utils';

interface CategoryView {
  id: string;
  name: string;
  category: string;
  subcategory: string;
}

function deriveExportType({ tx }: { tx: Transactions }): 'income' | 'expense' | 'transfer_in' | 'transfer_out' {
  const isTransfer = tx.transferNature === TRANSACTION_TRANSFER_NATURE.common_transfer;
  if (isTransfer) {
    return tx.transactionType === TRANSACTION_TYPES.income ? 'transfer_in' : 'transfer_out';
  }
  return tx.transactionType === TRANSACTION_TYPES.income ? 'income' : 'expense';
}

/** An amount in a text column, written at its currency's decimals like the numeric columns. */
function fmtAmount({ value, decimals }: { value: Money; decimals: number }): string {
  return value.toDecimalString(decimals);
}

/**
 * Compact, deterministic identifier for cross-referencing transactions in the
 * export (refund pairs, transfer pairs). We deliberately avoid leaking raw UUIDs
 * – the export is human-readable, and a row like
 * `"2025-12-04 Chase Checking -45.20 USD"` tells the reader exactly which other
 * row to find without a lookup table.
 */
function describeTransaction({
  tx,
  accountName,
  decimals,
}: {
  tx: Transactions;
  accountName: string;
  decimals: number;
}): string {
  const date = tx.time instanceof Date ? tx.time.toISOString().slice(0, 10) : String(tx.time).slice(0, 10);
  const amount = fmtAmount({ value: tx.amount, decimals });
  const signed = tx.transactionType === TRANSACTION_TYPES.income ? amount : `-${amount}`;
  return `${date} ${accountName} ${signed} ${tx.currencyCode}`;
}

export async function transformTransactions({
  userId,
  dateRange,
  accountIds: accountIdsFilter,
}: {
  userId: number;
  dateRange?: ExportDateRange;
  accountIds?: RecordId[];
}): Promise<TransactionRow[]> {
  // An export is the user's own copy of their data: everything they can see in the app
  // ships, plans included (the row carries an `isPlanned` column so they stay readable
  // as plans), balance adjustments included.
  const transactions = await findTransactions({
    where: {
      ...buildDateRangeClause({ field: 'time', dateRange }),
      ...buildAccountIdsClause({ field: 'accountId', accountIds: accountIdsFilter }),
    },
    planned: 'include',
    access: { creator: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
    order: [['time', 'ASC']],
  });
  if (transactions.length === 0) return [];

  const txIds = transactions.map((t) => t.id);
  const accountIds = [...new Set(transactions.map((t) => t.accountId).filter((id): id is RecordId => Boolean(id)))];
  const categoryIds = [...new Set(transactions.map((t) => t.categoryId).filter((id): id is RecordId => Boolean(id)))];
  const payeeIds = [...new Set(transactions.map((t) => t.payeeId).filter((id): id is RecordId => Boolean(id)))];

  // A member's transactions can sit on an owner's shared account, so names resolve against
  // every account the user can read; the filter keeps a stray foreign id from leaking a name.
  const accessibleAccountIds = new Set(await getAccessibleAccountIdsForUser({ userId }));
  async function findAccountNames({ ids }: { ids: RecordId[] }): Promise<Accounts[]> {
    const scoped = ids.filter((id) => accessibleAccountIds.has(String(id)));
    if (!scoped.length) return [];
    return Accounts.findAll({ where: { id: { [Op.in]: scoped } }, attributes: ['id', 'name'] });
  }

  const [accounts, categories, payees, splits, tagLinks, allTags, refundLinks, subLinks] = await Promise.all([
    findAccountNames({ ids: accountIds }),
    Categories.findAll({ where: { userId }, attributes: ['id', 'name', 'parentId'] }),
    payeeIds.length
      ? Payees.findAll({ where: { userId, id: { [Op.in]: payeeIds } }, attributes: ['id', 'name'] })
      : Promise.resolve([] as Payees[]),
    TransactionSplits.findAll({ where: { transactionId: { [Op.in]: txIds } } }),
    TransactionTags.findAll({ where: { transactionId: { [Op.in]: txIds } } }),
    Tags.findAll({ where: { userId }, attributes: ['id', 'name'] }),
    RefundTransactions.findAll({ where: { userId } }),
    SubscriptionTransactions.findAll({ where: { transactionId: { [Op.in]: txIds } } }),
  ]);

  const accountNameById = new Map(accounts.map((a) => [String(a.id), a.name]));
  const payeeNameById = new Map(payees.map((p) => [String(p.id), p.name]));
  const tagNameById = new Map(allTags.map((t) => [t.id, t.name]));

  const categoryById = new Map<string, Categories>(categories.map((c) => [c.id, c]));
  const categoryViewById = new Map<string, CategoryView>();
  for (const cat of categories) {
    const [root = cat.name, ...rest] = getCategoryPathNames({ categoryId: cat.id, byId: categoryById });
    categoryViewById.set(cat.id, { id: cat.id, name: cat.name, category: root, subcategory: rest.join(' > ') });
  }
  // Resolve referenced categories that don't belong to the user (e.g. share recipient
  // transactions attributed to an owner-only category). Don't synthesize a fake row
  // – we just leave the lookup as undefined and emit an empty subcategory cell.
  if (categoryIds.length) {
    const missing = categoryIds.filter((id) => !categoryViewById.has(id));
    if (missing.length) {
      const externalCats = await Categories.findAll({
        where: { id: { [Op.in]: missing } },
        attributes: ['id', 'name', 'parentId'],
      });
      for (const cat of externalCats) {
        categoryViewById.set(cat.id, { id: cat.id, name: cat.name, category: cat.name, subcategory: '' });
      }
    }
  }

  // Per-tx aggregations
  const splitsByTxId = new Map<string, TransactionSplits[]>();
  for (const split of splits) {
    const list = splitsByTxId.get(split.transactionId) ?? [];
    list.push(split);
    splitsByTxId.set(split.transactionId, list);
  }

  const splitTagLinks = splits.length
    ? await TransactionSplitTags.findAll({ where: { splitId: { [Op.in]: splits.map((split) => split.id) } } })
    : [];
  // On a shared account another member can tag a split of the user's transaction with their own tag.
  const foreignSplitTagIds = [...new Set(splitTagLinks.map((link) => link.tagId))].filter((id) => !tagNameById.has(id));
  if (foreignSplitTagIds.length) {
    const foreignTags = await Tags.findAll({
      where: { id: { [Op.in]: foreignSplitTagIds } },
      attributes: ['id', 'name'],
    });
    for (const tag of foreignTags) tagNameById.set(tag.id, tag.name);
  }
  const tagNamesBySplitId = new Map<string, string[]>();
  for (const link of splitTagLinks) {
    const name = tagNameById.get(link.tagId);
    if (!name) continue;
    const list = tagNamesBySplitId.get(link.splitId) ?? [];
    list.push(name);
    tagNamesBySplitId.set(link.splitId, list);
  }

  const tagNamesByTxId = new Map<string, string[]>();
  for (const link of tagLinks) {
    const name = tagNameById.get(link.tagId);
    if (!name) {
      logger.warn(
        `Data export: transaction ${link.transactionId} references missing tag ${link.tagId}; dropping from tags column.`,
      );
      continue;
    }
    const list = tagNamesByTxId.get(link.transactionId) ?? [];
    list.push(name);
    tagNamesByTxId.set(link.transactionId, list);
  }

  // RefundOf is filled on the refund side only – surfacing both directions
  // doubles the cell noise without adding information. A refund can link to
  // several originals, each covering `amount` of the refund (NULL = all of it).
  const refundLinksByRefundId = new Map<string, RefundTransactions[]>();
  for (const link of refundLinks) {
    if (!link.refundTxId || !link.originalTxId) continue;
    const list = refundLinksByRefundId.get(String(link.refundTxId)) ?? [];
    list.push(link);
    refundLinksByRefundId.set(String(link.refundTxId), list);
  }

  // Transfer pairs share a transferId. For a given tx, find the other tx with
  // the same transferId (the counterparty leg of the transfer).
  const txsByTransferId = new Map<string, Transactions[]>();
  for (const tx of transactions) {
    if (tx.transferNature === TRANSACTION_TRANSFER_NATURE.common_transfer && tx.transferId) {
      const list = txsByTransferId.get(tx.transferId) ?? [];
      list.push(tx);
      txsByTransferId.set(tx.transferId, list);
    }
  }

  const txById = new Map(transactions.map((t) => [t.id, t]));

  // An account filter fetches only one side of a transfer or refund pair, so the
  // counterparts are pulled in for the LinkedTransfer/RefundOf lookups alone –
  // adding them to `transactions` would export rows the filter excluded.
  if (accountIdsFilter) {
    const lonelyTransferIds = [...txsByTransferId.entries()]
      .filter(([, legs]) => legs.length < 2)
      .map(([transferId]) => transferId);
    const missingOriginalIds: RecordId[] = [];
    for (const tx of transactions) {
      for (const link of refundLinksByRefundId.get(String(tx.id)) ?? []) {
        if (!txById.has(link.originalTxId!)) missingOriginalIds.push(link.originalTxId!);
      }
    }

    if (lonelyTransferIds.length || missingOriginalIds.length) {
      const counterparts = await findTransactions({
        where: {
          [Op.or]: [
            ...(lonelyTransferIds.length ? [{ transferId: { [Op.in]: lonelyTransferIds } }] : []),
            ...(missingOriginalIds.length ? [{ id: { [Op.in]: missingOriginalIds } }] : []),
          ],
        },
        planned: 'include',
        access: { creator: userId },
        balanceAdjustments: 'include',
        completeness: 'all',
      });

      for (const tx of counterparts) {
        if (txById.has(tx.id)) continue;
        txById.set(tx.id, tx);
        if (tx.transferNature === TRANSACTION_TRANSFER_NATURE.common_transfer && tx.transferId) {
          txsByTransferId.set(tx.transferId, [...(txsByTransferId.get(tx.transferId) ?? []), tx]);
        }
      }

      const extraAccountIds = [
        ...new Set(
          counterparts
            .map((t) => t.accountId)
            .filter((id): id is RecordId => Boolean(id) && !accountNameById.has(String(id))),
        ),
      ];
      for (const account of await findAccountNames({ ids: extraAccountIds })) {
        accountNameById.set(String(account.id), account.name);
      }
    }
  }

  // Subscriptions linked to transactions. The `userId` clause is defensive:
  // subscription_transactions should only ever link rows owned by the same
  // user, but a wrong-direction link would silently leak another user's
  // subscription name into this export.
  const subIds = [...new Set(subLinks.map((l) => l.subscriptionId))];
  const subs = subIds.length
    ? await Subscriptions.findAll({ where: { userId, id: { [Op.in]: subIds } }, attributes: ['id', 'name'] })
    : [];
  const subNameById = new Map(subs.map((s) => [s.id, s.name]));
  const subNameByTxId = new Map<string, string>();
  for (const link of subLinks) {
    const name = subNameById.get(link.subscriptionId);
    if (!name) {
      logger.warn(
        `Data export: subscription_transaction link references missing subscription ${link.subscriptionId}; dropping from subscription column.`,
      );
      continue;
    }
    subNameByTxId.set(link.transactionId, name);
  }

  const resolveCategoryName = ({ id, context }: { id: RecordId; context: string }): string => {
    const view = categoryViewById.get(String(id));
    if (view) return view.name;
    logger.warn(
      `Data export: category reference ${id} could not be resolved (context=${context}); emitting unresolved sentinel.`,
    );
    return '(unresolved category)';
  };

  const resolveAccountName = ({ id, context }: { id: RecordId | null | undefined; context: string }): string =>
    id
      ? resolveRelationName({
          id: String(id),
          nameById: accountNameById,
          relation: 'account',
          context,
        })
      : '';

  // Rows on other owners' shared accounts follow the owner's definition of the currency.
  await attachTransactionCurrencyMeta({ transactions: [...txById.values()] });
  const decimalsOf = ({ tx }: { tx: Transactions }): number =>
    (tx as Transactions & { currencyMeta: CurrencyMeta }).currencyMeta.decimals;

  return transactions.map((tx): TransactionRow => {
    const accountName = resolveAccountName({ id: tx.accountId, context: `transaction ${tx.id}` });
    const view = tx.categoryId ? categoryViewById.get(tx.categoryId) : undefined;
    let categoryName: string;
    let subcategoryName: string;
    if (!tx.categoryId) {
      categoryName = '';
      subcategoryName = '';
    } else if (!view) {
      // FK set but the category row is missing – emit the sentinel so the
      // reader can see the gap instead of a blank cell.
      categoryName = resolveCategoryName({ id: tx.categoryId, context: `transaction ${tx.id}` });
      subcategoryName = '';
    } else {
      categoryName = view.category;
      subcategoryName = view.subcategory;
    }

    const txSplits = splitsByTxId.get(tx.id) ?? [];
    const splitsForJson = txSplits.length
      ? txSplits.map((s) => ({
          category: resolveCategoryName({ id: s.categoryId, context: `transaction ${tx.id} split ${s.id}` }),
          amount: s.amount.toNumber(),
          note: s.note ?? '',
          tags: tagNamesBySplitId.get(s.id) ?? [],
        }))
      : null;
    const splitDetails = txSplits.length
      ? txSplits
          .map((s) => {
            const catName = resolveCategoryName({
              id: s.categoryId,
              context: `transaction ${tx.id} split ${s.id}`,
            });
            const tagNames = tagNamesBySplitId.get(s.id);
            const label = tagNames ? `${catName} (${tagNames.join(', ')})` : catName;
            return `${label}: ${fmtAmount({ value: s.amount, decimals: decimalsOf({ tx }) })}`;
          })
          .join(' | ')
      : '';

    const refundOf = (refundLinksByRefundId.get(String(tx.id)) ?? [])
      .flatMap((link) => {
        const original = txById.get(link.originalTxId!);
        if (!original) return [];
        const originalAccountName = resolveAccountName({
          id: original.accountId,
          context: `transaction ${tx.id} refund-of`,
        });
        const described = describeTransaction({
          tx: original,
          accountName: originalAccountName,
          decimals: decimalsOf({ tx: original }),
        });
        return link.amount
          ? [`${described} (${fmtAmount({ value: link.amount, decimals: decimalsOf({ tx }) })} ${tx.currencyCode})`]
          : [described];
      })
      .join(' | ');

    let linkedTransfer = '';
    if (tx.transferId) {
      const pair = (txsByTransferId.get(tx.transferId) ?? []).find((other) => other.id !== tx.id);
      if (pair) {
        const pairAccountName = resolveAccountName({
          id: pair.accountId,
          context: `transaction ${tx.id} transfer-pair`,
        });
        linkedTransfer = describeTransaction({
          tx: pair,
          accountName: pairAccountName,
          decimals: decimalsOf({ tx: pair }),
        });
      }
    }

    return {
      date: tx.time instanceof Date ? tx.time.toISOString().slice(0, 10) : String(tx.time).slice(0, 10),
      time: tx.time instanceof Date ? tx.time.toISOString().slice(11, 19) : '',
      account: accountName,
      type: deriveExportType({ tx }),
      paymentType: tx.paymentType,
      category: categoryName,
      subcategory: subcategoryName,
      payee: resolveRelationName({
        id: tx.payeeId,
        nameById: payeeNameById,
        relation: 'payee',
        context: `transaction ${tx.id}`,
      }),
      amount: tx.amount.toNumber(),
      currency: tx.currencyCode ?? '',
      amountInBaseCurrency: tx.refAmount.toNumber(),
      baseCurrency: tx.refCurrencyCode ?? '',
      note: tx.note ?? '',
      externalUrl: tx.externalUrl ?? '',
      externalReference: tx.externalReference ?? '',
      location: tx.location ? `${tx.location.latitude},${tx.location.longitude}` : '',
      tags: tagNamesByTxId.get(tx.id) ?? [],
      splitDetails,
      splits: splitsForJson,
      refundOf,
      linkedTransfer,
      subscription: subNameByTxId.get(tx.id) ?? '',
      isPlanned: tx.isPlanned,
      excludeFromStats: tx.excludeFromStats,
    };
  });
}
